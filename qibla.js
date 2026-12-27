(function () {
  "use strict";

  var KAABA = { lat: 21.422487, lon: 39.826206 };
  var qibla = null, heading = null, rotation = 0, started = false, aligned = false;
  var el = {};

  function rad(d) { return d * Math.PI / 180; }
  function norm(a) { return ((a % 360) + 360) % 360; }

  function bearing(lat, lon) {
    var dLon = rad(KAABA.lon - lon), a = rad(lat), b = rad(KAABA.lat);
    var y = Math.sin(dLon) * Math.cos(b);
    var x = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dLon);
    return norm(Math.atan2(y, x) * 180 / Math.PI);
  }

  function distance(lat, lon) {
    var dLat = rad(KAABA.lat - lat), dLon = rad(KAABA.lon - lon);
    var h = Math.pow(Math.sin(dLat / 2), 2) +
      Math.cos(rad(lat)) * Math.cos(rad(KAABA.lat)) * Math.pow(Math.sin(dLon / 2), 2);
    return Math.round(12742 * Math.asin(Math.sqrt(h)));
  }

  function ticks() {
    var s = "";
    for (var a = 0; a < 360; a += 10) {
      s += '<line x1="150" y1="18" x2="150" y2="' + (a % 90 === 0 ? 40 : 28) +
        '" stroke="' + (a % 90 === 0 ? "#2fd3ac" : "#4a5872") +
        '" stroke-width="2" transform="rotate(' + a + ' 150 150)"/>';
    }
    return s;
  }

  function render() {
    var card = null;
    document.querySelectorAll("#more .content-card").forEach(function (item) {
      var h = item.querySelector("h3");
      if (h && h.textContent.indexOf("اتجاه القبلة") !== -1) card = item;
    });
    if (!card) return;

    var btn = "width:100%;padding:14px;margin-top:12px;border:0;border-radius:13px;" +
      "background:#0f7a62;color:#fff;font-size:16px;font-weight:bold";

    card.innerHTML =
      '<h3>🧭 اتجاه القبلة</h3>' +
      '<button id="q-btn" type="button" style="' + btn + '">📍 تحديد موقعي وتشغيل البوصلة</button>' +
      '<svg viewBox="0 0 300 300" style="width:100%;max-width:300px;display:block;margin:16px auto">' +
        '<circle id="q-ring" cx="150" cy="150" r="140" fill="#121c30" stroke="#26344f" stroke-width="4"/>' +
        '<g id="q-dial">' + ticks() +
          '<path d="M150 22 L141 48 L159 48 Z" fill="#e23b3b"/>' +
          '<g fill="#8b93a3" font-size="18" text-anchor="middle">' +
            '<text x="150" y="70" fill="#e23b3b" font-weight="bold">N</text>' +
            '<text x="243" y="156">E</text><text x="150" y="250">S</text><text x="57" y="156">W</text>' +
          '</g>' +
          '<g id="q-arrow" style="display:none">' +
            '<line x1="150" y1="150" x2="150" y2="62" stroke="#f2b90d" stroke-width="5"/>' +
            '<path d="M150 46 L139 70 L161 70 Z" fill="#f2b90d"/>' +
            '<text x="150" y="42" font-size="26" text-anchor="middle">🕋</text>' +
          '</g>' +
        '</g>' +
        '<circle cx="150" cy="150" r="11" fill="#121c30" stroke="#2fd3ac" stroke-width="5"/>' +
        '<path d="M150 22 L137 1 L163 1 Z" fill="#fff"/>' +
      '</svg>' +
      '<div style="text-align:center;line-height:2">' +
        '<div id="q-info" style="color:#e4c36c;font-size:18px"></div>' +
        '<div id="q-head" style="color:#b5c8bf">اتجاه جهازك: --</div>' +
        '<div id="q-status" style="color:#b5c8bf;font-size:14px" aria-live="polite"></div>' +
      '</div>';

    ["btn", "ring", "dial", "arrow", "info", "head", "status"].forEach(function (n) {
      el[n] = document.getElementById("q-" + n);
    });
    el.btn.addEventListener("click", start);
  }

  function update() {
    if (heading === null) return;
    var delta = norm(-heading - rotation + 180) - 180;
    rotation += delta;
    el.dial.setAttribute("transform", "rotate(" + rotation + " 150 150)");
    el.head.textContent = "اتجاه جهازك: " + Math.round(heading) % 360 + "°";

    if (qibla === null) return;
    var diff = Math.abs(norm(qibla - heading + 180) - 180);
    var now = diff <= 4;
    el.ring.setAttribute("stroke", now ? "#2fd3ac" : "#26344f");
    if (now !== aligned) {
      el.status.textContent = now ? "أنت الآن في اتجاه القبلة ✅" : "لفّ لحد ما الكعبة تبقى فوق";
      if (now && navigator.vibrate) navigator.vibrate(60);
    }
    aligned = now;
  }

  function onOrientation(e) {
    var h;
    if (typeof e.webkitCompassHeading === "number") {
      h = e.webkitCompassHeading;
    } else if (typeof e.alpha === "number" &&
      (e.absolute === true || e.type === "deviceorientationabsolute")) {
      var screenAngle = (screen.orientation && screen.orientation.angle) || 0;
      h = 360 - e.alpha + screenAngle;
    } else {
      return;
    }
    h = norm(h);
    if (heading === null) {
      heading = h;
      el.status.textContent = "البوصلة تعمل، لفّ بالموبايل وهو أفقي";
    } else {
      heading = norm(heading + (norm(h - heading + 180) - 180) * 0.25);
    }
    update();
  }

  function startSensor() {
    if (started) return;
    started = true;
    var listen = function () {
      window.addEventListener("deviceorientationabsolute", onOrientation, true);
      window.addEventListener("deviceorientation", onOrientation, true);
    };
    if (window.DeviceOrientationEvent &&
      typeof DeviceOrientationEvent.requestPermission === "function") {
      DeviceOrientationEvent.requestPermission().then(function (p) {
        if (p === "granted") listen();
      });
    } else {
      listen();
    }
    setTimeout(function () {
      if (heading === null) {
        el.status.textContent = "لا توجد قراءة من حساس البوصلة في هذا الجهاز";
      }
    }, 4000);
  }

  function start() {
    startSensor();
    el.info.textContent = "⏳ جارٍ تحديد موقعك...";
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = pos.coords.latitude, lon = pos.coords.longitude;
      qibla = bearing(lat, lon);
      el.arrow.style.display = "";
      el.arrow.setAttribute("transform", "rotate(" + qibla + " 150 150)");
      el.info.textContent = "القبلة: " + qibla.toFixed(1) + "°  •  المسافة لمكة: " +
        distance(lat, lon) + " كم";
      el.btn.textContent = "↻ إعادة تحديد الموقع";
      update();
    }, function () {
      el.info.textContent = "تعذر تحديد الموقع. تأكد من تشغيل GPS وإذن الموقع.";
    }, { enableHighAccuracy: false, timeout: 20000, maximumAge: 600000 });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", render);
  } else {
    render();
  }
})();
