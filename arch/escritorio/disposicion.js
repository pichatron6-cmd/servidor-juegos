// Disposición del escritorio estilo Mac para Plasma 6. La ejecuta escritorio-mac
// a través de org.kde.PlasmaShell.evaluateScript; los __MARCADORES__ se
// sustituyen por las listas de sensores que existen en este equipo.
var barraSensores = __BARRA__;
var usoSensores = __USO__;
var tempSensores = __TEMPS__;
var consumoSensores = __CONSUMO__;

// Refresco de los widgets en milisegundos: 2 s es fluido y apenas gasta
var REFRESCO = 2000;

function probar(f) { try { f(); } catch (e) { print("escritorio-mac: " + e); } }

function monitor(contenedor, titulo, cara, sensores, x, y, an, al) {
  if (sensores.length === 0) return null;
  var w = (x === undefined)
    ? contenedor.addWidget("org.kde.plasma.systemmonitor")
    : contenedor.addWidget("org.kde.plasma.systemmonitor", x, y, an, al);
  w.currentConfigGroup = ["Appearance"];
  w.writeConfig("title", titulo);
  w.writeConfig("chartFace", cara);
  w.writeConfig("updateRateLimit", REFRESCO);
  w.currentConfigGroup = ["Sensors"];
  w.writeConfig("highPrioritySensorIds", JSON.stringify(sensores));
  w.writeConfig("totalSensors", JSON.stringify([sensores[0]]));
  w.writeConfig("lowPrioritySensorIds", "[]");
  w.currentConfigGroup = [];
  return w;
}

// Se quitan los paneles actuales para no duplicar al volver a aplicar
panels().forEach(function (p) { p.remove(); });

// ---------- Barra superior: menú de inicio, menú global, sensores, bandeja y reloj
var barra = new Panel;
barra.location = "top";
barra.height = 2 * Math.round(gridUnit * 0.8);
probar(function () { barra.floating = false; });
probar(function () { barra.opacity = "translucent"; });

var inicio = barra.addWidget("org.kde.plasma.kickoff");
inicio.currentConfigGroup = ["Shortcuts"];
inicio.writeConfig("global", "Alt+F1");
barra.addWidget("org.kde.plasma.appmenu");
barra.addWidget("org.kde.plasma.panelspacer");
monitor(barra, "CPU", "org.kde.ksysguard.textonly", barraSensores);
barra.addWidget("org.kde.plasma.marginsseparator");
barra.addWidget("org.kde.plasma.systemtray");
var reloj = barra.addWidget("org.kde.plasma.digitalclock");
probar(function () {
  reloj.currentConfigGroup = ["Appearance"];
  reloj.writeConfig("showDate", "true");
  reloj.writeConfig("dateDisplayFormat", "BesideTime");
  reloj.writeConfig("dateFormat", "custom");
  reloj.writeConfig("customDateFormat", "ddd d MMM");
});

// ---------- Dock inferior: flotante, centrado, se aparta de las ventanas
var dock = new Panel;
dock.location = "bottom";
dock.height = 2 * Math.round(gridUnit * 1.6);
dock.lengthMode = "fit";
dock.alignment = "center";
dock.hiding = "dodgewindows";
probar(function () { dock.floating = true; });
probar(function () { dock.opacity = "translucent"; });

var tareas = dock.addWidget("org.kde.plasma.icontasks");
tareas.currentConfigGroup = ["General"];
tareas.writeConfig("launchers", [
  "preferred://filemanager",
  "preferred://browser",
  "applications:org.kde.konsole.desktop",
  "applications:org.kde.plasma-systemmonitor.desktop",
  "applications:steam.desktop",
  "applications:systemsettings.desktop"
]);
tareas.writeConfig("indicateAudioStreams", "true");
dock.addWidget("org.kde.plasma.marginsseparator");
probar(function () { dock.addWidget("org.kde.plasma.trash"); });

// ---------- Widgets de escritorio, arriba a la derecha (como los de macOS)
var escritorio = desktops()[0];
if (escritorio) {
  escritorio.widgets("org.kde.plasma.systemmonitor").forEach(function (w) { w.remove(); });
  var geo = screenGeometry(escritorio.screen);
  var an = 18 * gridUnit;
  var x = geo.width - an - 2 * gridUnit;
  var y = 3 * gridUnit;
  var hueco = gridUnit;

  monitor(escritorio, "Uso", "org.kde.ksysguard.horizontalbars", usoSensores, x, y, an, 8 * gridUnit);
  y += 8 * gridUnit + hueco;
  monitor(escritorio, "Temperatura y velocidad", "org.kde.ksysguard.textonly", tempSensores, x, y, an, 8 * gridUnit);
  y += 8 * gridUnit + hueco;
  monitor(escritorio, "Ventiladores y consumo", "org.kde.ksysguard.textonly", consumoSensores, x, y, an, 9 * gridUnit);
}
