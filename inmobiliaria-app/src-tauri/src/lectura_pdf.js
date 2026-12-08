// Lee la lectura del medidor desde el PDF de la factura (EPEC y Emprendimientos
// 2001). Se antepone a los revisores que se inyectan en la página de cada
// empresa. Sin librerías: descomprime el PDF y junta los textos que dibuja.
var LecturaPdf = (function () {
  async function inflar(bytes) {
    // Las facturas de gas declaran en el encabezado una "ventana" de compresión
    // más chica que la usada y el navegador las rechaza: se declara la máxima.
    if (bytes.length > 2 && (bytes[0] & 15) === 8) {
      bytes[0] = 0x78;
      bytes[1] = 0x9c;
    }
    var s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }

  function latin(bytes) {
    var t = "";
    for (var i = 0; i < bytes.length; i += 8192) t += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return t;
  }

  async function streams(buf) {
    var todo = latin(buf);
    var re = /stream\r?\n/g;
    var m;
    var salida = [];
    while ((m = re.exec(todo))) {
      var ini = m.index + m[0].length;
      var fin = todo.indexOf("endstream", ini);
      if (fin < 0) break;
      // Antes de "endstream" puede haber un salto de línea que no es del contenido.
      var cortes = [fin];
      if (buf[fin - 1] === 10) cortes.unshift(buf[fin - 2] === 13 ? fin - 2 : fin - 1);
      else if (buf[fin - 1] === 13) cortes.unshift(fin - 1);
      for (var i = 0; i < cortes.length; i++) {
        try {
          salida.push(latin(await inflar(buf.slice(ini, cortes[i]))));
          break;
        } catch (e) {}
      }
      re.lastIndex = fin + 9;
    }
    return salida;
  }

  // Tablas "ToUnicode": las facturas de gas guardan las letras como códigos.
  function mapaLetras(lista) {
    var mapa = {};
    var car = function (h) {
      return String.fromCharCode(parseInt(h.slice(0, 4), 16));
    };
    lista.forEach(function (s) {
      (s.match(/beginbfchar[\s\S]*?endbfchar/g) || []).forEach(function (b) {
        var re = /<([0-9A-Fa-f]{4})>\s*<([0-9A-Fa-f]{4,})>/g;
        var m;
        while ((m = re.exec(b))) mapa[parseInt(m[1], 16)] = car(m[2]);
      });
      (s.match(/beginbfrange[\s\S]*?endbfrange/g) || []).forEach(function (b) {
        var re = /<([0-9A-Fa-f]{4})>\s*<([0-9A-Fa-f]{4})>\s*<([0-9A-Fa-f]{4})>/g;
        var m;
        while ((m = re.exec(b))) {
          var a = parseInt(m[1], 16);
          var z = parseInt(m[2], 16);
          var u = parseInt(m[3], 16);
          for (var c = a; c <= z && c - a < 500; c++) mapa[c] = String.fromCharCode(u + c - a);
        }
      });
    });
    return mapa;
  }

  async function textos(buf) {
    var lista = await streams(buf);
    var mapa = mapaLetras(lista);
    var salida = [];
    lista.forEach(function (s) {
      if (!/\bT[jJ]\b/.test(s)) return;
      var re = /\(((?:\\[\s\S]|[^\\)])*)\)|<([0-9A-Fa-f]{4,})>/g;
      var m;
      while ((m = re.exec(s))) {
        if (m[1] !== undefined) salida.push(m[1].replace(/\\([()\\])/g, "$1"));
        else {
          var t = "";
          for (var i = 0; i + 4 <= m[2].length; i += 4) t += mapa[parseInt(m[2].slice(i, i + 4), 16)] || "?";
          salida.push(t);
        }
      }
    });
    return salida;
  }

  // Igual que textos(), pero junta los trozos de cada orden de escritura: así
  // quedan enteros los importes y los nombres de los conceptos.
  async function bloques(buf) {
    var lista = await streams(buf);
    var mapa = mapaLetras(lista);
    var salida = [];
    var cadena = function (lit, hex) {
      if (lit !== undefined) return lit.replace(/\\([()\\])/g, "$1");
      var t = "";
      for (var i = 0; i + 4 <= hex.length; i += 4) t += mapa[parseInt(hex.slice(i, i + 4), 16)] || "?";
      return t;
    };
    lista.forEach(function (s) {
      if (!/\bT[jJ]\b/.test(s)) return;
      // Grupos: 1 = contenido de [..] TJ, 2 = (texto) Tj, 3 = <códigos> Tj.
      var re = /\[((?:\((?:\\[\s\S]|[^\\)])*\)|<[0-9A-Fa-f]*>|[^\]()<>])*)\]\s*(?:TJ|')|(?:\(((?:\\[\s\S]|[^\\)])*)\)|<([0-9A-Fa-f]*)>)\s*(?:Tj|')/g;
      var m;
      while ((m = re.exec(s))) {
        var t = "";
        if (m[1] === undefined) t = cadena(m[2], m[3]);
        else {
          var parte = /\(((?:\\[\s\S]|[^\\)])*)\)|<([0-9A-Fa-f]*)>|(-?[\d.]+)/g;
          var p;
          while ((p = parte.exec(m[1]))) {
            if (p[3] === undefined) t += cadena(p[1], p[2]);
            else if (+p[3] < -250) { salida.push(t.trim()); t = ""; } // salto de columna
          }
        }
        salida.push(t.trim());
      }
    });
    return salida.filter(Boolean);
  }

  function entero(t) {
    return parseInt(String(t).replace(/\./g, "").replace(/,\d*$/, ""), 10);
  }

  // Sólo se acepta la lectura si la resta coincide con el consumo informado:
  // ante una factura distinta es preferible no mostrar nada a mostrar mal.
  function armar(medidor, fAnt, ant, fAct, act, dias, consumo, unidad) {
    var a = entero(ant);
    var b = entero(act);
    var c = entero(consumo);
    if (b - a !== c) return null;
    return { medidor: medidor, fecha_anterior: fAnt, anterior: a, fecha_actual: fAct, actual: b, dias: entero(dias), consumo: c, unidad: unidad };
  }

  var F = "(\\d\\d/\\d\\d/\\d{4})";

  function luz(lista) {
    var t = lista.join("¦");
    var m = t.match(new RegExp("(\\d{5,10})¦" + F + "¦([\\d.]+)¦" + F + "¦([\\d.]+)¦(\\d+)¦([\\d.]+)¦"));
    return m ? armar(m[1], m[2], m[3], m[4], m[5], m[6], m[7], "kWh") : null;
  }

  // En la factura de gas la fila se dibuja de derecha a izquierda:
  // período, días, consumo, lectura actual, fecha, lectura anterior, fecha, medidor.
  function gas(lista) {
    var t = lista.join("¦");
    var m = t.match(new RegExp("\\d\\d/\\d{4}¦(\\d+)¦([\\d.]+,\\d\\d)¦(\\d+)¦" + F + "¦(\\d+)¦" + F + "¦(\\d{5,10})¦"));
    return m ? armar(m[7], m[6], m[5], m[4], m[3], m[1], m[2], "m³") : null;
  }

  // ---- Resto de la factura: importes, fechas y detalle de lo que se cobra ----

  var IMPORTE = /^-?[\d.]*\d,\d\d$/;

  function pesos(t) {
    return parseFloat(String(t).replace(/[$\s.]/g, "").replace(",", "."));
  }

  function buscar(texto, re, n) {
    var m = texto.match(re);
    return m ? m[n || 1] : "";
  }

  // El detalle sólo se muestra si la suma de los conceptos da el total.
  function cierra(conceptos, total) {
    var suma = conceptos.reduce(function (a, c) {
      return a + (c.subtotal ? 0 : c.importe);
    }, 0);
    return conceptos.length > 0 && Math.abs(suma - total) < 0.06; // la empresa redondea renglón por renglón
  }

  // Luz: nombre, cantidad (a veces) e importe, hasta llegar al total.
  function conceptosLuz(b, total) {
    var i = b.indexOf("Bimestre");
    if (i < 0) return [];
    while (i < b.length && !/^(Cargo|Energ)/.test(b[i])) i++;
    var salida = [];
    var nombre = "";
    var cantidad = "";
    for (; i < b.length && nombre.length < 120; i++) {
      if (IMPORTE.test(b[i])) {
        salida.push({ nombre: nombre, cantidad: cantidad, importe: pesos(b[i]), subtotal: /^NETO/.test(nombre) });
        nombre = "";
        cantidad = "";
        // El redondeo es el último renglón; sin él, se corta al llegar al total.
        if (cierra(salida, total) && !/^Red/.test(b[i + 1] || "")) return salida;
      } else if (/^[\d.]+ ?(kWh|Días|kW)$/.test(b[i])) cantidad = b[i];
      else nombre += b[i];
    }
    return [];
  }

  // Gas: primero el importe y después el nombre (puede ocupar dos renglones).
  function conceptosGas(b, total) {
    var i = b.indexOf("SERVICIO DE GAS NATURAL");
    if (i < 0) return [];
    var salida = [];
    var actual = null;
    for (i++; i < b.length && !/^Mts asignados/.test(b[i]); i++) {
      if (/^\d{8} - \d{3}\/\d{3}$/.test(b[i]) || b[i] === "IVA Y OTROS IMPUESTOS") continue; // referencias internas
      if (/^\d\d\/\d{4}$/.test(b[i]) || /^[\d.]+,\d{3,}$/.test(b[i])) continue; // período y precio unitario
      if (!IMPORTE.test(b[i])) {
        if (actual) actual.nombre += (actual.nombre ? " " : "") + b[i].replace(/ +/g, " ");
      } else if (actual && !actual.nombre) {
        actual.cantidad = b[i] + " m³"; // m³ cobrados, entre el importe y el nombre
      } else {
        actual = { nombre: "", cantidad: "", importe: pesos(b[i]) };
        salida.push(actual);
      }
    }
    return cierra(salida, total) ? salida : [];
  }

  function facturaLuz(b) {
    var t = b.join("¦");
    var total = pesos(buscar(t, /¦\$ ?([\d.]+,\d\d)¦/) || "0");
    var cuota = t.match(/TOTAL FACTURADO EN ESTA LIQUIDACIÓN (\d) de (\d)¦(\d+) días¦([\d.]+) kWh/);
    var prox = t.match(/A facturar en próxima liquidación \d de \d¦(\d+) días¦([\d.]+) kWh/);
    var bimestre = t.match(/¦(\d)¦\d¦\d¦LIQUIDACIÓN DE SERVICIOS/);
    var anio = buscar(t, /¦(20\d\d)¦[\d.]+ kWh¦/);
    var historial = [];
    var re = /¦(\d)\/(\d\d)¦(\d)¦([\d.]+)¦(\d+)(?=¦)/g;
    var m;
    while ((m = re.exec(t))) {
      // La factura ya lista la cuota que todavía no cobró: no se muestra como historia.
      if (cuota && bimestre && m[1] === bimestre[1] && "20" + m[2] === anio && +m[3] > +cuota[1]) continue;
      historial.push({ periodo: m[1] + "/" + m[2] + " (" + m[3] + ")", consumo: entero(m[4]), dias: +m[5] });
    }
    return {
      numero: buscar(t, /¦([AB] \(\d+\) N° [\d-]+)¦/),
      emision: buscar(t, /¦CÓRDOBA (\d\d\/\d\d\/\d{4})¦/),
      vencimiento: buscar(t, /¦\$ ?[\d.]+,\d\d¦(\d\d\/\d\d\/\d{4})¦/),
      periodo: bimestre && anio ? "Bimestre " + bimestre[1] + " de " + anio : "",
      cuota: cuota ? cuota[1] + " de " + cuota[2] : "",
      categoria: buscar(t, /¦(\d+ [^¦]*(?:RESIDENCIAL|COMERCIAL|GENERAL|INDUSTRIAL)[^¦]*)¦/i),
      facturado: cuota ? cuota[4] + " kWh (" + cuota[3] + " días)" : "",
      pendiente: prox ? prox[2] + " kWh (" + prox[1] + " días)" : "",
      total: total,
      conceptos: conceptosLuz(b, total),
      deudaAnterior: [],
      sinDeuda: /NO EXISTEN deudas/.test(t),
      historial: historial.slice(0, 12),
    };
  }

  function facturaGas(b) {
    var t = b.join("¦");
    var total = pesos(buscar(t, /¦\$ ?([\d.]+,\d\d)¦TOTAL DE LA FACTURA/) || "0");
    var cat = t.match(/CATEGORIA ([^¦]*?) +SUBCATEGORIA ([^¦]+)¦/);
    var cuota = buscar(t, /Liquidación (\d de \d)/);
    var bimestre = buscar(t, /Bimestre: (\d)/);
    var periodo = buscar(t, /¦(\d\d\/\d{4})¦\d+¦[\d.]+,\d\d¦\d+¦/);
    var m3 = buscar(t, /Mts asignados a esta liquidación:¦([\d.]+,\d\d)/);
    var deuda = [];
    var re = /¦([\d.]+,?\d*)¦(SP[A-Z]-[\d-]+)¦(\d\d\/\d\d\/\d{4})(?=¦)/g;
    var m;
    while ((m = re.exec(t))) deuda.push({ numero: m[2], vencimiento: m[3], importe: pesos(m[1].indexOf(",") < 0 ? m[1] + ",00" : m[1]) });
    return {
      numero: buscar(t, /¦LIQ\. DE SERV\. ([AB] N° [\d ]+)¦/),
      emision: buscar(t, /¦(\d\d\/\d\d\/\d{4})¦Emisión:/),
      vencimiento: buscar(t, /¦(\d\d\/\d\d\/\d{4})¦Vencimiento¦CESP/),
      periodo: periodo + (bimestre ? " (bimestre " + bimestre + ")" : ""),
      cuota: cuota,
      categoria: cat ? cat[1] + " " + cat[2] : "",
      facturado: m3 ? m3 + " m³" : "",
      pendiente: "",
      total: total,
      conceptos: conceptosGas(b, total),
      deudaAnterior: deuda,
      sinDeuda: /No se encontraron Comprobantes/.test(t),
      historial: [],
    };
  }

  // Si algo falla acá, la lectura del medidor se muestra igual.
  async function factura(tipo, buf) {
    try {
      var b = await bloques(buf);
      var f = tipo === "gas" ? facturaGas(b) : facturaLuz(b);
      return f.total ? f : null;
    } catch (e) {
      return null;
    }
  }

  return { textos: textos, bloques: bloques, factura: factura, luz: luz, gas: gas };
})();
