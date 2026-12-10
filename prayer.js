(function () {
  "use strict";

  // ==========================================
  // يَقِين - الصلاة والأذان
  // المواقيت: حساب محلي احتياطي + تحديث من AlAdhan
  // ==========================================

  const METHOD = 5;
  const FAJR_ANGLE = 19.5;
  const ISHA_ANGLE = 17.5;

  const CACHE_KEY = "yaqeen_prayer_times_v3";
  const SETTINGS_KEY = "yaqeen_prayer_settings_v1";
  const LOCATION_KEY = "yaqeen_prayer_location_v1";
  const ALERTS_KEY = "yaqeen_prayer_alerts_v1";

  const DEFAULT_LOCATION = {
    latitude: 30.0444,
    longitude: 31.2357,
    city: "القاهرة - مصر"
  };

  const AUDIO_BASE = new URL("./assets/audio/", document.baseURI).href;

  const PRAYERS = [
    { id: "Fajr", name: "الفجر", element: "fajr-time" },
    { id: "Dhuhr", name: "الظهر", element: "dhuhr-time" },
    { id: "Asr", name: "العصر", element: "asr-time" },
    { id: "Maghrib", name: "المغرب", element: "maghrib-time" },
    { id: "Isha", name: "العشاء", element: "isha-time" }
  ];

  const ADHANS = {
    rifaat: { name: "الشيخ محمد رفعت", file: "محمد رفعت.mp4" },
    naqshbandi: { name: "الشيخ النقشبندي", file: "اذان.mp4" }
  };

  const DUA_FILE = "الشعراوي.mp4";

  let locationData = loadLocation();
  let prayerTimes = null;
  let currentAudio = null;
  let timer = null;
  let isLoading = false;
  let lastCheckedMinute = "";
  let lastDate = todayKey();

  let nativeScheduleRunning = false;
  let nativeScheduleQueued = false;
  let lastNativeScheduleSignature = "";

  // ==========================================
  // أدوات عامة
  // ==========================================

  function clampNumber(value, min, max, fallback) {
    const number = Number(value);
    return Number.isFinite(number)
      ? Math.max(min, Math.min(max, number))
      : fallback;
  }

  function todayKey() {
    const d = new Date();
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0")
    ].join("-");
  }

  function dateKey(date) {
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");
  }

  function getPrayerDateTime(time) {
    if (!time) return null;

    const parts = String(time).split(":");
    const hour = Number(parts[0]);
    const minute = Number(parts[1]);

    if (
      !Number.isFinite(hour) ||
      !Number.isFinite(minute) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      return null;
    }

    const date = new Date();
    date.setHours(hour, minute, 0, 0);
    return date;
  }

  // فرق ساعة المنطقة المختارة (من timezone.js) عن ساعة الجهاز بالدقائق
  // بيتطبق على العرض فقط، أما الأذان والمنبّهات فبتفضل على ساعة الجهاز
  function getZoneShiftMinutes() {
    try {
      if (
        window.YaqeenTime &&
        typeof window.YaqeenTime.getShiftMinutes === "function"
      ) {
        const shift = Number(window.YaqeenTime.getShiftMinutes());
        return Number.isFinite(shift) ? shift : 0;
      }
    } catch (error) {
      console.warn("تعذر قراءة فرق التوقيت:", error);
    }
    return 0;
  }

  function formatTime(time) {
    if (!time) return "--:--";

    const parts = String(time).split(":");
    const hour = Number(parts[0]);
    const minute = Number(parts[1]);

    if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
      return "--:--";
    }

    const date = new Date();
    date.setHours(hour, minute, 0, 0);
    date.setMinutes(date.getMinutes() + getZoneShiftMinutes());

    return date.toLocaleTimeString("ar-EG", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
  }

  function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  }

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function normalizeMinutes(value) {
    let n = Math.round(value);
    n = ((n % 1440) + 1440) % 1440;

    return pad2(Math.floor(n / 60)) + ":" + pad2(n % 60);
  }

  // ==========================================
  // حساب المواقيت محليًا
  // ==========================================

  function radians(degrees) {
    return degrees * Math.PI / 180;
  }

  function degrees(value) {
    return value * 180 / Math.PI;
  }

  function normalizeDegrees(value) {
    return ((value % 360) + 360) % 360;
  }

  function normalizeHours(value) {
    return ((value % 24) + 24) % 24;
  }

  function julianDay(year, month, day) {
    let y = year;
    let m = month;

    if (m <= 2) {
      y -= 1;
      m += 12;
    }

    const a = Math.floor(y / 100);
    const b = 2 - a + Math.floor(a / 4);

    return Math.floor(365.25 * (y + 4716)) +
      Math.floor(30.6001 * (m + 1)) +
      day + b - 1524.5;
  }

  function solarPosition(jd) {
    const d = jd - 2451545.0;

    const g = radians(
      normalizeDegrees(357.529 + 0.98560028 * d)
    );

    const q = normalizeDegrees(
      280.459 + 0.98564736 * d
    );

    const longitude = radians(
      normalizeDegrees(
        q +
        1.915 * Math.sin(g) +
        0.020 * Math.sin(2 * g)
      )
    );

    const obliquity = radians(
      23.439 - 0.00000036 * d
    );

    const rightAscension = normalizeHours(
      degrees(
        Math.atan2(
          Math.cos(obliquity) * Math.sin(longitude),
          Math.cos(longitude)
        )
      ) / 15
    );

    const declination = Math.asin(
      Math.sin(obliquity) * Math.sin(longitude)
    );

    const equation = normalizeHours(
      q / 15 - rightAscension
    );

    const eqTime = equation > 12
      ? equation - 24
      : equation;

    return {
      declination,
      equation: eqTime
    };
  }

  function hourAngle(latitude, declination, altitude) {
    const lat = radians(latitude);

    const numerator =
      Math.sin(radians(altitude)) -
      Math.sin(lat) * Math.sin(declination);

    const denominator =
      Math.cos(lat) * Math.cos(declination);

    const value = numerator / denominator;

    if (
      !Number.isFinite(value) ||
      value < -1 ||
      value > 1
    ) {
      return null;
    }

    return degrees(Math.acos(value)) / 15;
  }

  function calculatePrayerTimesForDate(date) {
    const latitude = Number(locationData.latitude);
    const longitude = Number(locationData.longitude);

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      throw new Error("إحداثيات الموقع غير صحيحة");
    }

    const jd = julianDay(
      date.getFullYear(),
      date.getMonth() + 1,
      date.getDate()
    );

    const sun = solarPosition(jd);
    const timezone = -date.getTimezoneOffset() / 60;

    const solarNoon =
      12 + timezone - longitude / 15 - sun.equation;

    const sunriseAngle = hourAngle(
      latitude,
      sun.declination,
      -0.833
    );

    const fajrAngle = hourAngle(
      latitude,
      sun.declination,
      -FAJR_ANGLE
    );

    const ishaAngle = hourAngle(
      latitude,
      sun.declination,
      -ISHA_ANGLE
    );

    const nightLength =
      sunriseAngle === null ? 12 : 2 * sunriseAngle;

    const fajrPortion =
      nightLength * (FAJR_ANGLE / 60);

    const ishaPortion =
      nightLength * (ISHA_ANGLE / 60);

    const fajrHours = fajrAngle === null
      ? solarNoon - (fajrPortion / 2)
      : solarNoon - fajrAngle;

    const sunriseHours = sunriseAngle === null
      ? solarNoon - 6
      : solarNoon - sunriseAngle;

    const sunsetHours = sunriseAngle === null
      ? solarNoon + 6
      : solarNoon + sunriseAngle;

    const asrFactor = 1;

    const asrAltitude = degrees(
      Math.atan(
        1 / (
          asrFactor +
          Math.tan(
            Math.abs(
              radians(latitude) - sun.declination
            )
          )
        )
      )
    );

    const asrAngle = hourAngle(
      latitude,
      sun.declination,
      asrAltitude
    );

    const asrHours = asrAngle === null
      ? solarNoon + 3
      : solarNoon + asrAngle;

    const ishaHours = ishaAngle === null
      ? sunsetHours + ishaPortion
      : solarNoon + ishaAngle;

    return {
      Fajr: normalizeMinutes(fajrHours * 60),
      Sunrise: normalizeMinutes(sunriseHours * 60),
      Dhuhr: normalizeMinutes((solarNoon + 2 / 60) * 60),
      Asr: normalizeMinutes(asrHours * 60),
      Maghrib: normalizeMinutes(sunsetHours * 60),
      Isha: normalizeMinutes(ishaHours * 60)
    };
  }

  function calculateTodayOffline() {
    prayerTimes = calculatePrayerTimesForDate(new Date());

    savePrayerCache(prayerTimes, new Date());
    renderPrayerTimes();

    return prayerTimes;
  }

  // ==========================================
  // الإعدادات
  // ==========================================

  function defaultSettings() {
    const result = {};
    PRAYERS.forEach(prayer => {
      result[prayer.id] = {
        adhanEnabled: true,
        adhanMode: "auto",
        adhanVoice: "rifaat",
        adhanVolume: 80,
        duaEnabled: true,
        duaVolume: 80,
        timeOffsetMinutes: 0,
        alertEnabled: true,
        iqamaEnabled: true,
        iqamaMinutes: 15
      };
    });
    return result;
  }

  function loadSettings() {
    const defaults = defaultSettings();
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
      if (!saved) return defaults;

      PRAYERS.forEach(prayer => {
        defaults[prayer.id] = {
          ...defaults[prayer.id],
          ...(saved[prayer.id] || {})
        };
        const s = defaults[prayer.id];

        if (!["auto", "manual"].includes(s.adhanMode)) s.adhanMode = "auto";
        if (!ADHANS[s.adhanVoice]) s.adhanVoice = "rifaat";

        s.adhanVolume = clampNumber(s.adhanVolume, 0, 100, 80);
        s.duaVolume = clampNumber(s.duaVolume, 0, 100, 80);
        s.timeOffsetMinutes = clampNumber(s.timeOffsetMinutes, -60, 60, 0);
        s.iqamaMinutes = clampNumber(s.iqamaMinutes, 1, 180, 15);

        ["adhanEnabled", "duaEnabled", "alertEnabled", "iqamaEnabled"]
          .forEach(key => { s[key] = s[key] !== false; });
      });
      return defaults;
    } catch (error) {
      console.error("خطأ في إعدادات الصلاة:", error);
      return defaults;
    }
  }

  let settings = loadSettings();

  function saveSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
      console.error("تعذر حفظ الإعدادات:", error);
    }
  }

  // ==========================================
  // الموقع
  // ==========================================

  function loadLocation() {
    try {
      const saved = JSON.parse(localStorage.getItem(LOCATION_KEY) || "null");
      if (saved &&
          Number.isFinite(Number(saved.latitude)) &&
          Number.isFinite(Number(saved.longitude))) {
        return {
          latitude: Number(saved.latitude),
          longitude: Number(saved.longitude),
          city: saved.city || "الموقع المحفوظ"
        };
      }
    } catch (error) {
      console.error("خطأ في قراءة الموقع:", error);
    }
    return { ...DEFAULT_LOCATION };
  }

  function saveLocation() {
    try {
      localStorage.setItem(LOCATION_KEY, JSON.stringify(locationData));
    } catch (error) {
      console.error("تعذر حفظ الموقع:", error);
    }
  }

  function getLocation() {
    return new Promise(resolve => {
      if (!navigator.geolocation) {
        resolve(false);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        position => {
          locationData = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            city: "موقعك الحالي"
          };
          saveLocation();
          resolve(true);
        },
        () => resolve(false),
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 3600000 }
      );
    });
  }

  // ==========================================
  // طلب الموقع عند أول تشغيل
  // بيرجّع true لو طلب الموقع وحمّل المواقيت بنفسه،
  // و false لو مش أول تشغيل (يعني initPrayerSystem هو اللي يحمّل)
  // ==========================================

  async function askForLocationOnFirstRun() {
    const ASKED_KEY = "yaqeen_location_asked_v1";

    try {
      // لو الموقع محفوظ قبل كده أو اتطلب قبل كده، منطلبوش تاني
      if (localStorage.getItem(LOCATION_KEY) ||
          localStorage.getItem(ASKED_KEY)) {
        return false;
      }
      localStorage.setItem(ASKED_KEY, "1");
    } catch (error) {
      return false;
    }

    const success = await getLocation();

    if (success) {
      updateLocationLabel();
      lastNativeScheduleSignature = "";
    } else {
      setText(
        "prayer-audio-status",
        "لم يتم تحديد موقعك، تم استخدام القاهرة. يمكنك تحديث الموقع من إعدادات الصلاة."
      );
    }

    await loadPrayerTimes();
    return true;
  }

  // ==========================================
  // واجهة إعدادات الصلاة
  // ==========================================

  function createPrayerInterface() {
    const section = document.getElementById("prayer");
    if (!section) return;

    if (document.getElementById("yaqeen-prayer-settings")) {
      renderPrayerCards();
      connectLegacyPrayerSettings();
      return;
    }

    section.insertAdjacentHTML("beforeend", `
      <div id="yaqeen-prayer-settings" class="yaqeen-prayer-settings">
        <div class="prayer-settings-header">
          <h2>🕌 إعدادات الصلاة والأذان</h2>
          <p>خصص إعدادات كل صلاة بالطريقة التي تناسبك</p>
        </div>
        <div class="prayer-location-box">
          <h3>📍 موقع مواقيت الصلاة</h3>
          <p id="prayer-location-name"></p>
          <button type="button" id="refresh-prayer-location">تحديث الموقع</button>
        </div>
        <div class="prayer-notification-box">
          <h3>🔔 إشعارات الصلاة</h3>
          <p>اسمح للتطبيق بإرسال تنبيهات الصلاة والإقامة.</p>
          <button type="button" id="enable-prayer-notifications">تفعيل إشعارات الصلاة</button>
          <button type="button" id="test-prayer-notification">تجربة الإشعارات</button>
          <button type="button" id="enable-exact-prayer-alarms">السماح بالتنبيه الدقيق للأذان على أندرويد</button>
          <button type="button" id="enable-battery-exemption">استثناء يقين من توفير البطارية (مهم للأذان)</button>
          <p id="prayer-notification-status">حالة الإشعارات غير محددة</p>
        </div>
        <div class="prayer-cards" id="prayer-settings-cards"></div>
        <div class="prayer-audio-test">
          <button type="button" id="test-prayer-dua">▶ تجربة دعاء الشيخ الشعراوي</button>
          <button type="button" id="stop-prayer-audio">إيقاف صوت الأذان والدعاء</button>
          <p id="prayer-audio-status">اختر صوت الأذان أو الدعاء وجربه</p>
        </div>
        <p class="prayer-save-message">يتم حفظ إعداداتك تلقائيًا على جهازك.</p>
      </div>
    `);

    renderPrayerCards();
    connectLegacyPrayerSettings();

    document.getElementById("refresh-prayer-location")
      ?.addEventListener("click", async event => {
        const button = event.currentTarget;
        button.disabled = true;
        button.textContent = "جارٍ تحديد الموقع...";
        const success = await getLocation();
        button.disabled = false;
        button.textContent = "تحديث الموقع";

        if (!success) {
          alert("تعذر تحديد موقعك. اسمح بالوصول للموقع من إعدادات الجهاز.");
          return;
        }

        updateLocationLabel();
        await loadPrayerTimes();
      });

    document.getElementById("stop-prayer-audio")
      ?.addEventListener("click", stopAudio);
    document.getElementById("test-prayer-dua")
      ?.addEventListener("click", () => playDua("Fajr", true));
    document.getElementById("enable-prayer-notifications")
      ?.addEventListener("click", requestNotifications);
    document.getElementById("test-prayer-notification")
      ?.addEventListener("click", testNotification);
    document.getElementById("enable-exact-prayer-alarms")
      ?.addEventListener("click", requestNativeExactAlarmPermission);
    document.getElementById("enable-battery-exemption")
      ?.addEventListener("click", requestBatteryExemption);

    updateNotificationStatus();
    updateLocationLabel();
  }

  function updateLocationLabel() {
    setText("prayer-location-name", locationData.city);
    setText("prayer-city", locationData.city);
    setText("city-name", locationData.city);
  }

  // ==========================================
  // ربط الإعدادات القديمة
  // ==========================================

  function connectLegacyPrayerSettings() {
    const adhanToggle = document.getElementById("adhan-enabled");
    const iqamaToggle = document.getElementById("iqama-enabled");

    if (adhanToggle) {
      adhanToggle.checked = PRAYERS.every(p => settings[p.id].adhanEnabled);
      adhanToggle.onchange = () => {
        PRAYERS.forEach(p => { settings[p.id].adhanEnabled = adhanToggle.checked; });
        saveSettings();
        renderPrayerCards();
        lastNativeScheduleSignature = "";
        scheduleNativePrayerAlarms();
      };
    }

    if (iqamaToggle) {
      iqamaToggle.checked = PRAYERS.every(p => settings[p.id].iqamaEnabled);
      iqamaToggle.onchange = () => {
        PRAYERS.forEach(p => { settings[p.id].iqamaEnabled = iqamaToggle.checked; });
        saveSettings();
        renderPrayerCards();
      };
    }
  }

  // ==========================================
  // بطاقات الإعدادات
  // ==========================================

  function renderPrayerCards() {
    const container = document.getElementById("prayer-settings-cards");
    if (!container) return;

    container.innerHTML = PRAYERS.map(prayer => {
      const s = settings[prayer.id];
      return `
        <div class="prayer-setting-card" data-prayer="${prayer.id}">
          <h3>🕌 صلاة ${prayer.name}</h3>
          <label><input type="checkbox" data-setting="adhanEnabled" ${s.adhanEnabled ? "checked" : ""}> تشغيل الأذان</label>
          <label>طريقة الأذان
            <select data-setting="adhanMode">
              <option value="auto" ${s.adhanMode === "auto" ? "selected" : ""}>تلقائي</option>
              <option value="manual" ${s.adhanMode === "manual" ? "selected" : ""}>يدوي</option>
            </select>
          </label>
          <label>صوت الأذان
            <select data-setting="adhanVoice">
              <option value="rifaat" ${s.adhanVoice === "rifaat" ? "selected" : ""}>الشيخ محمد رفعت</option>
              <option value="naqshbandi" ${s.adhanVoice === "naqshbandi" ? "selected" : ""}>الشيخ النقشبندي</option>
            </select>
          </label>
          <label>مستوى صوت الأذان: <span data-volume-label="adhanVolume">${s.adhanVolume}</span>%
            <input type="range" min="0" max="100" value="${s.adhanVolume}" data-setting="adhanVolume">
          </label>
          <label><input type="checkbox" data-setting="alertEnabled" ${s.alertEnabled ? "checked" : ""}> تنبيه قبل الصلاة بـ15 دقيقة</label>
          <label><input type="checkbox" data-setting="iqamaEnabled" ${s.iqamaEnabled ? "checked" : ""}> تنبيه الإقامة</label>
          <label>مدة الإقامة بالدقائق
            <input type="number" min="1" max="180" value="${s.iqamaMinutes}" data-setting="iqamaMinutes">
          </label>
          <label><input type="checkbox" data-setting="duaEnabled" ${s.duaEnabled ? "checked" : ""}> تشغيل دعاء الشيخ الشعراوي بعد الأذان</label>
          <label>مستوى صوت الدعاء: <span data-volume-label="duaVolume">${s.duaVolume}</span>%
            <input type="range" min="0" max="100" value="${s.duaVolume}" data-setting="duaVolume">
          </label>
          <label>تعديل وقت الصلاة بالدقائق
            <input type="number" min="-60" max="60" value="${s.timeOffsetMinutes}" data-setting="timeOffsetMinutes">
          </label>
          <button type="button" data-action="test-adhan">▶ تجربة الأذان</button>
        </div>
      `;
    }).join("");

    container.querySelectorAll("[data-setting]").forEach(input => {
      input.addEventListener("change", handleSettingChange);
      if (input.type === "range") {
        input.addEventListener("input", handleSettingChange);
      }
    });

    container.querySelectorAll('[data-action="test-adhan"]')
      .forEach(button => {
        button.addEventListener("click", event => {
          const card = event.currentTarget.closest("[data-prayer]");
          if (card) playAdhan(card.dataset.prayer, true);
        });
      });
  }

  function handleSettingChange(event) {
    const input = event.currentTarget;
    const card = input.closest("[data-prayer]");
    if (!card) return;

    const prayerId = card.dataset.prayer;
    const key = input.dataset.setting;
    if (!key || !settings[prayerId]) return;

    let value;
    if (input.type === "checkbox") value = input.checked;
    else if (input.type === "number" || input.type === "range") value = Number(input.value);
    else value = input.value;

    if (key === "adhanVolume" || key === "duaVolume") value = clampNumber(value, 0, 100, 80);
    if (key === "iqamaMinutes") value = clampNumber(value, 1, 180, 15);
    if (key === "timeOffsetMinutes") value = clampNumber(value, -60, 60, 0);

    settings[prayerId][key] = value;
    saveSettings();

    const label = card.querySelector(`[data-volume-label="${key}"]`);
    if (label) label.textContent = value;

    if (key === "timeOffsetMinutes") renderPrayerTimes();
    if (key === "adhanEnabled" || key === "iqamaEnabled") connectLegacyPrayerSettings();

    if ([
      "adhanEnabled", "adhanMode", "adhanVoice", "adhanVolume",
      "alertEnabled", "duaEnabled", "duaVolume", "timeOffsetMinutes"
    ].includes(key)) {
      lastNativeScheduleSignature = "";
      scheduleNativePrayerAlarms();
    }
  }

  // ==========================================
  // تخزين المواقيت وتحميلها
  // ==========================================

  function savePrayerCache(timings, date) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({
        date: dateKey(date),
        latitude: locationData.latitude,
        longitude: locationData.longitude,
        timings
      }));
    } catch (error) {
      console.error("تعذر حفظ المواقيت:", error);
    }
  }

  function loadCachedPrayerTimes() {
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      if (cached && cached.timings && cached.date === todayKey() &&
          Number(cached.latitude) === Number(locationData.latitude) &&
          Number(cached.longitude) === Number(locationData.longitude)) {
        prayerTimes = cached.timings;
        renderPrayerTimes();
        return true;
      }
    } catch (error) {
      console.error("خطأ قراءة المواقيت المحفوظة:", error);
    }
    return false;
  }

  async function loadPrayerTimes() {
    if (isLoading) return;
    isLoading = true;

    try {
      calculateTodayOffline();
      setText("prayer-audio-status", "المواقيت محسوبة على الجهاز، ويمكن استخدامها دون إنترنت.");
      lastNativeScheduleSignature = "";
      scheduleNativePrayerAlarms();
    } catch (offlineError) {
      console.error("تعذر الحساب المحلي للمواقيت:", offlineError);
      if (!loadCachedPrayerTimes()) {
        setText("prayer-audio-status", "تعذر حساب المواقيت. راجع إعدادات الموقع.");
      }
    }

    try {
      const now = new Date();
      const date = [
        pad2(now.getDate()),
        pad2(now.getMonth() + 1),
        now.getFullYear()
      ].join("-");

      const url = "https://api.aladhan.com/v1/timings/" + date +
        "?latitude=" + encodeURIComponent(locationData.latitude) +
        "&longitude=" + encodeURIComponent(locationData.longitude) +
        "&method=" + METHOD;

      const controller = typeof AbortController !== "undefined"
        ? new AbortController()
        : null;
      const timeoutId = controller
        ? window.setTimeout(() => controller.abort(), 12000)
        : null;

      let response;
      try {
        response = await fetch(url, controller ? { signal: controller.signal } : {});
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }

      if (!response.ok) throw new Error("تعذر الاتصال بخدمة المواقيت");
      const result = await response.json();
      if (!result.data || !result.data.timings) {
        throw new Error("بيانات المواقيت غير صحيحة");
      }

      prayerTimes = result.data.timings;
      savePrayerCache(prayerTimes, now);
      renderPrayerTimes();
      lastNativeScheduleSignature = "";
      scheduleNativePrayerAlarms();
      setText("prayer-audio-status", "تم تحديث مواقيت الصلاة من الخدمة وحفظها على الجهاز.");
    } catch (error) {
      console.warn("تعذر تحديث المواقيت من الإنترنت، سيستمر الحساب المحلي:", error);
      setText("prayer-audio-status", "المواقيت تعمل بالحساب المحلي دون إنترنت.");
    } finally {
      isLoading = false;
    }
  }

  function getAdjustedTime(prayerId) {
    if (!prayerTimes || !prayerTimes[prayerId]) return null;
    const original = String(prayerTimes[prayerId]).split(" ")[0];
    const date = getPrayerDateTime(original);
    if (!date) return null;

    date.setMinutes(date.getMinutes() + settings[prayerId].timeOffsetMinutes);
    return pad2(date.getHours()) + ":" + pad2(date.getMinutes());
  }

  function renderPrayerTimes() {
    if (!prayerTimes) return;
    PRAYERS.forEach(prayer => {
      const time = getAdjustedTime(prayer.id);
      const element = document.getElementById(prayer.element);
      if (element && time) element.textContent = formatTime(time);
    });
    updateNextPrayer();
  }

  // ==========================================
  // الصلاة القادمة والعد التنازلي
  // ==========================================

  function updateNextPrayer() {
    if (!prayerTimes) return;
    const now = new Date();
    let next = null;

    for (const prayer of PRAYERS) {
      const time = getAdjustedTime(prayer.id);
      const date = getPrayerDateTime(time);
      if (date && date > now) {
        next = { ...prayer, date, time };
        break;
      }
    }

    if (!next) {
      setText("next-prayer-name", "الفجر");
      setText("next-prayer-time", "غدًا");
      setText("countdown", "غدًا");
      setText("next-prayer-countdown", "غدًا");
      return;
    }

    setText("next-prayer-name", next.name);
    setText("next-prayer-time", formatTime(next.time));

    const remaining = Math.max(0, next.date.getTime() - now.getTime());
    const hours = Math.floor(remaining / 3600000);
    const minutes = Math.floor((remaining % 3600000) / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);
    const text = pad2(hours) + ":" + pad2(minutes) + ":" + pad2(seconds);

    setText("countdown", text);
    setText("next-prayer-countdown", text);
  }

  // ==========================================
  // الصوت
  // ==========================================

  function stopAudio() {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio = null;
    }
    setText("prayer-audio-status", "تم إيقاف الصوت");
  }

  function playAudio(file, volume, label, onEnded) {
    stopAudio();
    const audio = new Audio(AUDIO_BASE + encodeURIComponent(file));
    audio.volume = clampNumber(volume, 0, 100, 80) / 100;
    audio.preload = "auto";
    currentAudio = audio;

    audio.addEventListener("ended", () => {
      if (currentAudio === audio) currentAudio = null;
      if (typeof onEnded === "function") onEnded();
    });

    audio.addEventListener("error", () => {
      if (currentAudio === audio) currentAudio = null;
      setText("prayer-audio-status", "تعذر تشغيل الملف الصوتي. تأكد من وجود الملف داخل assets/audio.");
    });

    setText("prayer-audio-status", "جارٍ تشغيل " + label);
    audio.play().catch(error => {
      console.error("خطأ تشغيل الصوت:", error);
      setText("prayer-audio-status", "تعذر التشغيل. اضغط زر تجربة الصوت أولًا للسماح بتشغيل الصوت.");
    });
  }

  function playAdhan(prayerId, testMode) {
    const s = settings[prayerId];
    if (!s || (!s.adhanEnabled && !testMode)) return;

    const voice = ADHANS[s.adhanVoice] || ADHANS.rifaat;
    const shouldPlayDua = !testMode && s.duaEnabled;

    playAudio(
      voice.file,
      s.adhanVolume,
      "أذان " + voice.name,
      shouldPlayDua ? () => playDua(prayerId, false) : null
    );
  }

  function playDua(prayerId, testMode) {
    const s = settings[prayerId];
    if (!s || (!s.duaEnabled && !testMode)) return;
    playAudio(DUA_FILE, s.duaVolume, "دعاء الشيخ الشعراوي");
  }

  // ==========================================
  // الإشعارات
  // ==========================================

  async function requestNotifications() {
    const nativePlugin = getNativePrayerPlugin();
    if (nativePlugin && typeof nativePlugin.requestNotificationPermission === "function") {
      try {
        await nativePlugin.requestNotificationPermission();
        setText("prayer-notification-status", "اسمح بالإشعارات من النافذة التي ظهرت.");
      } catch (error) {
        console.error("خطأ طلب إذن الإشعارات:", error);
        setText("prayer-notification-status",
          "تعذر طلب الإذن. فعّل الإشعارات من إعدادات أندرويد.");
      }
      return;
    }

    if (!("Notification" in window)) {
      setText("prayer-notification-status", "هذا الجهاز لا يدعم إشعارات المتصفح.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      updateNotificationStatus();
      if (permission === "granted") showNotification("يقين", "تم تفعيل إشعارات الصلاة بنجاح");
    } catch (error) {
      console.error("خطأ طلب الإشعارات:", error);
    }
  }

  function updateNotificationStatus() {
    let status = "الإشعارات غير مدعومة";
    if ("Notification" in window) {
      if (Notification.permission === "granted") status = "الإشعارات مفعلة";
      else if (Notification.permission === "denied") status = "الإشعارات محظورة من إعدادات الجهاز";
      else status = "لم يتم تفعيل الإشعارات بعد";
    }
    setText("prayer-notification-status", status);
  }

  async function showNotification(title, body) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const options = {
      body,
      icon: "./assets/icon-512 (1).png",
      badge: "./assets/icon-512 (1).png",
      dir: "rtl",
      lang: "ar"
    };
    try {
      if ("serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.showNotification) {
          await registration.showNotification(title, options);
          return;
        }
      }
      new Notification(title, options);
    } catch (error) {
      console.error("تعذر عرض الإشعار:", error);
    }
  }

  function testNotification() {
    if (!("Notification" in window) || Notification.permission !== "granted") {
      requestNotifications();
      return;
    }
    showNotification("تجربة إشعارات يقين", "الإشعارات تعمل بنجاح بإذن الله");
  }

  function loadAlertHistory() {
    try {
      return JSON.parse(localStorage.getItem(ALERTS_KEY) || "{}");
    } catch (error) {
      return {};
    }
  }

  function saveAlertHistory(history) {
    try {
      localStorage.setItem(ALERTS_KEY, JSON.stringify(history));
    } catch (error) {
      console.error("تعذر حفظ سجل التنبيهات:", error);
    }
  }

  function sendOnce(key, title, body) {
    const history = loadAlertHistory();
    if (history[key]) return;
    history[key] = true;
    saveAlertHistory(history);
    showNotification(title, body);
  }

  // ==========================================
  // متابعة المواقيت والتنبيهات داخل التطبيق
  // ==========================================

  function checkPrayerEvents() {
    if (!prayerTimes) return;
    const now = new Date();
    const currentDate = todayKey();
    const currentMinute = currentDate + "-" + pad2(now.getHours()) + ":" + pad2(now.getMinutes());
    if (lastCheckedMinute === currentMinute) return;
    lastCheckedMinute = currentMinute;

    PRAYERS.forEach(prayer => {
      const s = settings[prayer.id];
      const time = getAdjustedTime(prayer.id);
      const prayerDate = getPrayerDateTime(time);
      if (!prayerDate) return;

      const key = currentDate + "-" + prayer.id;
      const difference = Math.round((prayerDate.getTime() - now.getTime()) / 60000);

      if (difference === 15 && s.alertEnabled) {
        sendOnce(key + "-before", "اقترب موعد صلاة " + prayer.name,
          "متبقي 15 دقيقة على صلاة " + prayer.name);
      }

      if (difference === 0) {
        sendOnce(key + "-adhan", "حان الآن موعد صلاة " + prayer.name, "حي على الصلاة");
        if (s.adhanEnabled && s.adhanMode === "auto") playAdhan(prayer.id, false);
        if (s.iqamaEnabled) scheduleIqamaNotification(prayer, s, key);
      }
    });
  }

  function scheduleIqamaNotification(prayer, settingsForPrayer, prayerKey) {
    const delay = settingsForPrayer.iqamaMinutes * 60000;
    window.setTimeout(() => {
      sendOnce(prayerKey + "-iqama", "موعد الإقامة", "حان موعد إقامة صلاة " + prayer.name);
    }, delay);
  }

  // ==========================================
  // تغيير اليوم
  // ==========================================

  function startPrayerTimer() {
    if (timer) clearInterval(timer);
    timer = setInterval(() => {
      const currentDate = todayKey();
      if (currentDate !== lastDate) {
        lastDate = currentDate;
        lastCheckedMinute = "";
        prayerTimes = null;
        lastNativeScheduleSignature = "";
        loadPrayerTimes();
      }
      checkPrayerEvents();
      updateNextPrayer();
    }, 1000);
  }

  // ==========================================
  // جدولة أندرويد الأصلية
  // ==========================================

  function getNativePrayerPlugin() {
    return window.Capacitor?.Plugins?.YaqeenPrayer || null;
  }

  function buildNativeScheduleForDay(day, timings, schedules) {
    PRAYERS.forEach(prayer => {
      const prayerSettings = settings[prayer.id];
      if (!prayerSettings) return;

      const rawTime = String(timings[prayer.id] || "").split(" ")[0];
      const parts = rawTime.split(":");
      const hour = Number(parts[0]);
      const minute = Number(parts[1]);

      if (!Number.isFinite(hour) || !Number.isFinite(minute) ||
          hour < 0 || hour > 23 || minute < 0 || minute > 59) return;

      const prayerDate = new Date(day);
      prayerDate.setHours(hour, minute, 0, 0);
      prayerDate.setMinutes(prayerDate.getMinutes() +
        (Number(prayerSettings.timeOffsetMinutes) || 0));

      if (prayerSettings.alertEnabled) {
        const alertDate = new Date(prayerDate);
        alertDate.setMinutes(alertDate.getMinutes() - 15);
        if (alertDate.getTime() > Date.now()) {
          schedules.push({
            type: "alert",
            time: alertDate.getTime(),
            name: prayer.name,
            sound: "yaqeen_pre_prayer",
            dua: false
          });
        }
      }

      if (prayerSettings.adhanEnabled &&
          prayerSettings.adhanMode === "auto" &&
          prayerDate.getTime() > Date.now()) {
        const voice = ADHANS[prayerSettings.adhanVoice] || ADHANS.rifaat;
        schedules.push({
          type: "adhan",
          time: prayerDate.getTime(),
          name: prayer.name,
          sound: voice.file === ADHANS.naqshbandi.file
            ? "yaqeen_nashqbandi"
            : "yaqeen_mohamed_refaat",
          dua: prayerSettings.duaEnabled === true
        });
      }
    });
  }

  async function requestBatteryExemption() {
    const plugin = getNativePrayerPlugin();

    if (!plugin || typeof plugin.requestIgnoreBatteryOptimizations !== "function") {
      setText("prayer-notification-status",
        "هذا الإعداد متاح داخل نسخة أندرويد الجديدة من التطبيق.");
      return;
    }

    try {
      await plugin.requestIgnoreBatteryOptimizations();
      setText("prayer-notification-status",
        "اختر «السماح» في النافذة التي ظهرت ثم ارجع إلى يقين.");
    } catch (error) {
      console.error("تعذر طلب استثناء البطارية:", error);
      setText("prayer-notification-status",
        "تعذر فتح الإعداد. من إعدادات أندرويد اجعل بطارية يقين «غير مقيّد».");
    }
  }

  async function requestNativeExactAlarmPermission() {
    const plugin = getNativePrayerPlugin();
    if (!plugin || typeof plugin.requestExactAlarmPermission !== "function") {
      setText("prayer-notification-status",
        "إعداد التنبيه الدقيق متاح داخل نسخة أندرويد من التطبيق.");
      return;
    }
    try {
      await plugin.requestExactAlarmPermission();
      setText("prayer-notification-status",
        "إذا ظهرت إعدادات أندرويد، فعّل السماح بالتنبيهات الدقيقة ثم ارجع إلى يقين.");
    } catch (error) {
      console.error("تعذر طلب صلاحية التنبيه الدقيق:", error);
      setText("prayer-notification-status",
        "تعذر فتح إعدادات التنبيه الدقيق. راجع أذونات التطبيق في أندرويد.");
    }
  }

  async function scheduleNativePrayerAlarms() {
    const plugin = getNativePrayerPlugin();
    if (!plugin || typeof plugin.schedule !== "function") return;

    if (nativeScheduleRunning) {
      nativeScheduleQueued = true;
      return;
    }

    const signature = JSON.stringify({
      date: todayKey(),
      location: locationData,
      settings
    });

    if (signature === lastNativeScheduleSignature) return;
    nativeScheduleRunning = true;

    try {
      const schedules = [];

      for (let offset = 0; offset < 14; offset++) {
        const day = new Date();
        day.setHours(0, 0, 0, 0);
        day.setDate(day.getDate() + offset);

        const timings = offset === 0 && prayerTimes
          ? prayerTimes
          : calculatePrayerTimesForDate(day);

        buildNativeScheduleForDay(day, timings, schedules);
      }

      schedules.sort((a, b) => a.time - b.time);
      const result = await plugin.schedule({ schedules });

      if (result && result.permissionRequired) {
        setText("prayer-notification-status",
          "يلزم السماح بالتنبيهات الدقيقة من الزر الموجود أعلاه حتى يعمل الأذان والتطبيق مغلقًا.");
        return;
      }

      if (result && result.scheduled) {
        lastNativeScheduleSignature = signature;
        const alertCount = schedules.filter(item => item.type === "alert").length;
        const adhanCount = schedules.filter(item => item.type === "adhan").length;
        setText("prayer-notification-status",
          "تمت جدولة " + alertCount + " تنبيهًا قبل الصلاة و" +
          adhanCount + " موعد أذان للأيام الـ14 القادمة على أندرويد.");
      }
    } catch (error) {
      console.error("تعذرت جدولة الصلاة على أندرويد:", error);
      setText("prayer-notification-status",
        "تعذر تحديث جدول الصلاة. ستظل الجدولة السابقة كما هي.");
    } finally {
      nativeScheduleRunning = false;
      if (nativeScheduleQueued) {
        nativeScheduleQueued = false;
        lastNativeScheduleSignature = "";
        scheduleNativePrayerAlarms();
      }
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      lastNativeScheduleSignature = "";
      scheduleNativePrayerAlarms();
    }
  });

  // تحديث المواقيت المعروضة فورًا لما المنطقة الزمنية أو وضع الصيفي/الشتوي يتغير
  window.addEventListener("yaqeen-timezone-change", () => {
    renderPrayerTimes();
  });

  // ==========================================
  // بدء النظام
  // ==========================================

  async function initPrayerSystem() {
    createPrayerInterface();
    lastDate = todayKey();

    const hasCache = loadCachedPrayerTimes();
    if (!hasCache) {
      try {
        calculateTodayOffline();
      } catch (error) {
        console.error("تعذر الحساب المحلي عند بدء التطبيق:", error);
      }
    }

    updateLocationLabel();
    updateNotificationStatus();
    connectLegacyPrayerSettings();

    scheduleNativePrayerAlarms();

    try {
      const nativePlugin = getNativePrayerPlugin();
      if (nativePlugin && !localStorage.getItem("yaqeen_native_setup_asked_v1")) {
        localStorage.setItem("yaqeen_native_setup_asked_v1", "1");
        if (typeof nativePlugin.requestNotificationPermission === "function") {
          nativePlugin.requestNotificationPermission();
        }
      }
    } catch (error) {
      console.warn("setup prompt skipped:", error);
    }

    startPrayerTimer();

    // أول تشغيل: نطلب الموقع الأول وبعدين نحمّل المواقيت بالموقع الجديد
    // بعد كده (أو لو الموقع محفوظ): تحميل عادي
    askForLocationOnFirstRun()
      .then(handled => {
        if (!handled) loadPrayerTimes();
      })
      .catch(error => {
        console.error("تعذر طلب الموقع:", error);
        loadPrayerTimes();
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPrayerSystem, { once: true });
  } else {
    initPrayerSystem();
  }
})();
