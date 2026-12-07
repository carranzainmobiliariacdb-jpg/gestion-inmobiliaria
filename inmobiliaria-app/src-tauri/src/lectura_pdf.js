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

  return { textos: textos, luz: luz, gas: gas };
})();
