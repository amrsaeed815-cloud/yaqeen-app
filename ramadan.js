
(function () {
  "use strict";

  // =========================================
  // يَقِين - نظام رمضان
  // الإمساكية والعداد والمدفعان والإشعارات
  // =========================================

  const API = "https://api.aladhan.com/v1";
  const METHOD = 5;

  const CACHE_KEY = "yaqeen_ramadan_calendar_v2";
  const SETTINGS_KEY = "yaqeen_ramadan_settings_v1";
  const LOCATION_KEY = "yaqeen_prayer_location_v1";
  const PRAYER_CACHE_KEY = "yaqeen_prayer_times_v3";
  const AUDIO_ENABLED_KEY = "yaqeen_ramadan_audio_enabled_v1";

  const AUDIO_BASE = new URL(
    "./assets/audio/",
    document.baseURI
  ).href;

  const IFTAR_FILE = "iftar-cannon.mp3";
  const IMSAK_FILE = "imsak-cannon.mp3";

  const SUHOOR_DEFAULT = 30;
  const IMSAK_DEFAULT = 10;
  const HIJRI_MONTH = 9;

  let locationData = null;

  let timeZone =
    Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  let ramadanDays = [];
  let ramadanHijriYear = null;
  let calendarYear = new Date().getFullYear();

  let loading = false;

  let notificationTimer = null;
  let audioTimer = null;
  let countdownTimer = null;

  let ramadanAudioEnabled = false;
  let activeAudio = null;
  let activeAudioType = null;

  const audioAttempted = new Set();
  const notifiedEvents = new Set();

  let settings = {
    suhoorMinutes: SUHOOR_DEFAULT,
    imsakMinutes: IMSAK_DEFAULT,
    notificationsEnabled: false
  };

  const $ = id => document.getElementById(id);
  const pad = n => String(n).padStart(2, "0");

  // =========================================
  // أدوات التاريخ والوقت
  // =========================================

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, ch => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[ch]);
  }

  function getLocalDate(date) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);

    const values = {};

    parts.forEach(part => {
      if (part.type !== "literal") {
        values[part.type] = part.value;
      }
    });

    return `${values.year}-${values.month}-${values.day}`;
  }

  function gregorianDateToISO(value) {
    const parts = String(value || "").split("-");

    return parts.length === 3
      ? `${parts[2]}-${parts[1]}-${parts[0]}`
      : null;
  }

  function dateTime(dateString, timeString) {
    const match = String(timeString || "").match(
      /^(\d{1,2}):(\d{2})/
    );

    if (!match || !dateString) return null;

    const parts = dateString.split("-").map(Number);

    if (parts.length !== 3) return null;

    const target = Date.UTC(
      parts[0],
      parts[1] - 1,
      parts[2],
      Number(match[1]),
      Number(match[2])
    );

    let guess = target;

    for (let i = 0; i < 4; i++) {
      const formatted = new Intl.DateTimeFormat("en-GB", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23"
      }).formatToParts(new Date(guess));

      const values = {};

      formatted.forEach(part => {
        if (part.type !== "literal") {
          values[part.type] = Number(part.value);
        }
      });

      const represented = Date.UTC(
        values.year,
        values.month - 1,
        values.day,
        values.hour,
        values.minute,
        values.second
      );

      guess += target - represented;
    }

    return new Date(guess);
  }

  function formatTime(value) {
    const match = String(value || "").match(
      /^(\d{1,2}):(\d{2})/
    );

    if (!match) return "--:--";

    const hour = Number(match[1]);

    return `${pad(hour % 12 || 12)}:${match[2]} ${
      hour < 12 ? "صباحًا" : "مساءً"
    }`;
  }

  function formatDateTimeClock(date) {
    if (!date || Number.isNaN(date.getTime())) {
      return "--:--";
    }

    return new Intl.DateTimeFormat("ar-EG", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    }).format(date);
  }

  // =========================================
  // الإعدادات
  // =========================================

  function loadSettings() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(SETTINGS_KEY) || "null"
      );

      if (saved) {
        settings.suhoorMinutes = Math.min(
          120,
          Math.max(
            5,
            Number(saved.suhoorMinutes) || SUHOOR_DEFAULT
          )
        );

        settings.imsakMinutes = Math.min(
          60,
          Math.max(
            1,
            Number(saved.imsakMinutes) || IMSAK_DEFAULT
          )
        );

        settings.notificationsEnabled =
          saved.notificationsEnabled === true;
      }
    } catch (error) {
      console.warn("Ramadan settings read:", error);
    }

    try {
      ramadanAudioEnabled =
        localStorage.getItem(AUDIO_ENABLED_KEY) === "true";
    } catch (error) {}
  }

  function saveSettings() {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify(settings)
      );
    } catch (error) {
      console.warn("Ramadan settings save:", error);
    }
  }

  // =========================================
  // الموقع الجغرافي
  // =========================================

  function setCoordinates(lat, lon, zone) {
    const latitude = Number(lat);
    const longitude = Number(lon);

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      throw new Error("بيانات الموقع غير صحيحة");
    }

    locationData = {
      latitude,
      longitude
    };

    timeZone =
      zone ||
      Intl.DateTimeFormat().resolvedOptions().timeZone ||
      "UTC";
  }

  function readSavedLocation() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(LOCATION_KEY) || "null"
      );

      if (
        saved &&
        Number.isFinite(Number(saved.latitude)) &&
        Number.isFinite(Number(saved.longitude))
      ) {
        setCoordinates(
          saved.latitude,
          saved.longitude,
          saved.timeZone
        );

        return true;
      }
    } catch (error) {}

    try {
      const prayer = JSON.parse(
        localStorage.getItem(PRAYER_CACHE_KEY) || "null"
      );

      if (
        prayer &&
        Number.isFinite(Number(prayer.latitude)) &&
        Number.isFinite(Number(prayer.longitude))
      ) {
        setCoordinates(
          prayer.latitude,
          prayer.longitude,
          prayer.timeZone
        );

        return true;
      }
    } catch (error) {}

    return false;
  }

  // =========================================
  // حفظ الإمساكية واسترجاعها
  // =========================================

  function loadCalendarCacheAnyLocation() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(CACHE_KEY) || "null"
      );

      if (
        !saved ||
        !Array.isArray(saved.days) ||
        saved.days.length < 29 ||
        saved.latitude == null ||
        saved.longitude == null ||
        !saved.timeZone
      ) {
        return false;
      }

      setCoordinates(
        saved.latitude,
        saved.longitude,
        saved.timeZone
      );

      ramadanDays = saved.days;
      ramadanHijriYear = saved.hijriYear || null;
      calendarYear = Number(saved.gregorianYear) || calendarYear;

      return true;
    } catch (error) {
      return false;
    }
  }

  function loadCalendarCacheForCurrentLocation() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(CACHE_KEY) || "null"
      );

      if (
        !saved ||
        !Array.isArray(saved.days) ||
        saved.days.length < 29 ||
        !locationData
      ) {
        return false;
      }

      const distance =
        Math.abs(Number(saved.latitude) - locationData.latitude) +
        Math.abs(Number(saved.longitude) - locationData.longitude);

      if (
        distance > 0.01 ||
        saved.timeZone !== timeZone ||
        Number(saved.gregorianYear) !== calendarYear
      ) {
        return false;
      }

      ramadanDays = saved.days;
      ramadanHijriYear = saved.hijriYear || null;

      return true;
    } catch (error) {
      return false;
    }
  }

  function saveCalendar() {
    if (!locationData || !ramadanDays.length) return;

    try {
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({
          latitude: locationData.latitude,
          longitude: locationData.longitude,
          timeZone,
          hijriYear: ramadanHijriYear,
          gregorianYear: calendarYear,
          days: ramadanDays
        })
      );
    } catch (error) {
      console.warn("Ramadan calendar cache:", error);
    }
  }

  // =========================================
  // الاتصال بخدمة المواقيت
  // =========================================

  async function requestAPI(url) {
    const response = await fetch(url, {
      cache: "no-store"
    });

    if (!response.ok) {
      throw new Error(
        "فشل الاتصال بخدمة المواقيت: " + response.status
      );
    }

    const result = await response.json();

    if (
      result.code !== 200 ||
      result.data === undefined
    ) {
      throw new Error("استجابة المواقيت غير صحيحة");
    }

    return result.data;
  }

  function locationParams() {
    return new URLSearchParams({
      latitude: String(locationData.latitude),
      longitude: String(locationData.longitude),
      method: String(METHOD),
      timezonestring: timeZone,
      latitudeAdjustmentMethod: "3"
    }).toString();
  }

  async function fetchRamadanCalendar(year) {
    const hijriYear = Number(
      await requestAPI(
        `${API}/islamicYearFromGregorianForRamadan/${year}`
      )
    );

    if (!Number.isInteger(hijriYear)) {
      throw new Error("تعذر تحديد السنة الهجرية");
    }

    const data = await requestAPI(
      `${API}/hijriCalendar/${HIJRI_MONTH}/${hijriYear}?${locationParams()}`
    );

    if (!Array.isArray(data) || !data.length) {
      throw new Error("الإمساكية فارغة");
    }

    const days = data
      .filter(item =>
        item.date &&
        item.date.hijri &&
        item.date.gregorian &&
        Number(item.date.hijri.month.number) === HIJRI_MONTH &&
        item.timings
      )
      .map(item => ({
        hijriDay: Number(item.date.hijri.day),
        hijriDate: item.date.hijri.date,
        gregorianDate: item.date.gregorian.date,
        date: gregorianDateToISO(item.date.gregorian.date),
        timings: item.timings
      }))
      .filter(day =>
        day.date &&
        day.hijriDay >= 1 &&
        day.timings.Fajr &&
        day.timings.Maghrib
      )
      .sort((a, b) => a.hijriDay - b.hijriDay);

    if (days.length < 29) {
      throw new Error("الإمساكية غير مكتملة");
    }

    return {
      hijriYear,
      days
    };
  }

  // =========================================
  // إنشاء واجهة رمضان
  // =========================================

  function createInterface() {
    const section = $("ramadan");
    const calendar = $("ramadan-calendar");

    if (!section || !calendar) return;

    // إنشاء العداد أو استخدام الموجود.
    // لا نحذف العداد القديم.

    let countdown = $("ramadan-countdown");

    if (!countdown) {
      countdown = document.createElement("div");

      countdown.id = "ramadan-countdown";
      countdown.className = "content-card";

      countdown.innerHTML = `
        <h3 style="text-align:center">
          ⏳ العد التنازلي لرمضان
        </h3>

        <p
          id="ramadan-countdown-title"
          style="text-align:center;font-weight:bold"
        >
          جاري حساب الموعد القادم...
        </p>

        <div
          id="ramadan-countdown-time"
          style="
            text-align:center;
            font-size:30px;
            font-weight:bold;
            color:#E5B85C;
            direction:ltr;
            padding:10px
          "
        >
          --:--:--
        </div>

        <p
          id="ramadan-countdown-date"
          style="text-align:center;font-size:13px"
        ></p>
      `;
    }

    // إصلاح مكان ظهور العداد: قبل جدول الإمساكية مباشرة.
    if (calendar.parentElement) {
      calendar.parentElement.insertBefore(
        countdown,
        calendar
      );
    }

    const parent = calendar.parentElement || section;

    if (!$("ramadan-status")) {
      const status = document.createElement("p");

      status.id = "ramadan-status";
      status.className = "ramadan-status";
      status.textContent = "جاري تجهيز الإمساكية...";

      parent.insertBefore(status, countdown);
    }

    if (!$("ramadan-cannons")) {
      const card = document.createElement("div");

      card.id = "ramadan-cannons";
      card.className = "content-card";

      card.innerHTML = `
        <h3>💥 مدفعا رمضان</h3>

        <p>
          فعّل الصوت مرة واحدة، وسيتم فحص موعد المدفعين
          تلقائيًا أثناء تشغيل التطبيق.
        </p>

        <div style="
          display:flex;
          gap:10px;
          flex-wrap:wrap;
          justify-content:center
        ">

          <button
            type="button"
            id="ramadan-enable-iftar-audio"
            class="feature-card"
            style="
              background:linear-gradient(135deg,#E5B85C,#9D7028);
              color:#17120A;
              font-weight:bold
            "
          >
            🔊 تفعيل صوت المدفعين
          </button>

          <button
            type="button"
            id="ramadan-preview-iftar"
            class="feature-card"
          >
            ▶ تجربة مدفع الإفطار
          </button>

          <button
            type="button"
            id="ramadan-stop-iftar"
            class="feature-card"
          >
            ■ إيقاف الإفطار
          </button>

          <button
            type="button"
            id="ramadan-preview-imsak"
            class="feature-card"
          >
            ▶ تجربة مدفع الإمساك
          </button>

          <button
            type="button"
            id="ramadan-stop-imsak"
            class="feature-card"
          >
            ■ إيقاف الإمساك
          </button>

        </div>

        <p
          id="ramadan-audio-status"
          style="text-align:center;font-size:13px"
        ></p>
      `;

      parent.insertBefore(card, calendar);
    }

    if (!$("ramadan-settings")) {
      const card = document.createElement("div");

      card.id = "ramadan-settings";
      card.className = "content-card";

      card.innerHTML = `
        <h3>⚙️ إعدادات رمضان</h3>

        <label for="ramadan-imsak-minutes">
          مدفع الإمساك قبل الفجر بـ
        </label>

        <input
          id="ramadan-imsak-minutes"
          type="number"
          min="1"
          max="60"
          value="${settings.imsakMinutes}"
        >

        <span>دقيقة</span>

        <br><br>

        <label>
          <input
            id="ramadan-notifications"
            type="checkbox"
            ${settings.notificationsEnabled ? "checked" : ""}
          >
          تفعيل تنبيهات رمضان
        </label>

        <br><br>

        <button
          type="button"
          id="ramadan-notification-permission"
          class="feature-card"
        >
          🔔 السماح بالإشعارات
        </button>

        <p id="ramadan-notification-status"></p>
      `;

      section.appendChild(card);
    }

    bindSettings();
  }

  // =========================================
  // ربط الأزرار
  // =========================================

  function bindOnce(id, event, handler) {
    const element = $(id);

    if (!element || element.dataset.bound === "true") {
      return;
    }

    element.dataset.bound = "true";
    element.addEventListener(event, handler);
  }

  function bindSettings() {
    const suhoor = $("suhoor-minutes");

    if (suhoor) {
      suhoor.value = settings.suhoorMinutes;

      bindOnce("suhoor-minutes", "change", function () {
        settings.suhoorMinutes = Math.min(
          120,
          Math.max(
            5,
            Number(this.value) || SUHOOR_DEFAULT
          )
        );

        this.value = settings.suhoorMinutes;
        saveSettings();
      });
    }

    const imsak = $("ramadan-imsak-minutes");

    if (imsak) {
      imsak.value = settings.imsakMinutes;
    }

    const notifications = $("ramadan-notifications");

    if (notifications) {
      notifications.checked = settings.notificationsEnabled;
    }

    bindOnce(
      "ramadan-enable-iftar-audio",
      "click",
      enableRamadanAudio
    );

    bindOnce(
      "ramadan-preview-iftar",
      "click",
      () => playRamadanAudio("iftar", false)
    );

    bindOnce(
      "ramadan-preview-imsak",
      "click",
      () => playRamadanAudio("imsak", false)
    );

    bindOnce(
      "ramadan-stop-iftar",
      "click",
      () => stopRamadanAudio("iftar")
    );

    bindOnce(
      "ramadan-stop-imsak",
      "click",
      () => stopRamadanAudio("imsak")
    );

    bindOnce(
      "ramadan-imsak-minutes",
      "change",
      function () {
        settings.imsakMinutes = Math.min(
          60,
          Math.max(
            1,
            Number(this.value) || IMSAK_DEFAULT
          )
        );

        this.value = settings.imsakMinutes;

        saveSettings();
        renderCalendar();
        updateCountdown();
      }
    );

    bindOnce(
      "ramadan-notifications",
      "change",
      function () {
        settings.notificationsEnabled = this.checked;

        saveSettings();
        updateNotificationStatus();
      }
    );

    bindOnce(
      "ramadan-notification-permission",
      "click",
      requestNotifications
    );

    updateNotificationStatus();

    const audioButton = $("ramadan-enable-iftar-audio");

    if (audioButton && ramadanAudioEnabled) {
      audioButton.textContent = "✅ صوت المدفعين مفعّل";
    }
  }

  // =========================================
  // عرض الإمساكية
  // =========================================

  function renderCalendar() {
    const container = $("ramadan-calendar");

    if (!container || !ramadanDays.length) return;

    const today = getLocalDate(new Date());

    const rows = ramadanDays.map(day => {
      const fajr = dateTime(
        day.date,
        day.timings.Fajr
      );

      const imsak = fajr
        ? new Date(
            fajr.getTime() -
            settings.imsakMinutes * 60000
          )
        : null;

      return `
        <tr ${
          day.date === today
            ? 'class="ramadan-today"'
            : ""
        }>
          <td>${day.hijriDay}</td>

          <td>${escapeHTML(day.gregorianDate)}</td>

          <td>${formatDateTimeClock(imsak)}</td>

          <td>${formatTime(day.timings.Fajr)}</td>

          <td>${formatTime(day.timings.Sunrise)}</td>

          <td>${formatTime(day.timings.Dhuhr)}</td>

          <td>${formatTime(day.timings.Asr)}</td>

          <td>${formatTime(day.timings.Maghrib)}</td>

          <td>${formatTime(day.timings.Isha)}</td>
        </tr>
      `;
    }).join("");

    container.innerHTML = `
      <div
        class="ramadan-table-wrapper"
        style="overflow-x:auto;width:100%"
      >

        <table
          class="ramadan-table"
          style="
            width:100%;
            border-collapse:collapse;
            min-width:740px
          "
        >

          <thead>
            <tr>
              <th>اليوم</th>
              <th>التاريخ</th>
              <th>الإمساك</th>
              <th>الفجر</th>
              <th>الشروق</th>
              <th>الظهر</th>
              <th>العصر</th>
              <th>الإفطار</th>
              <th>العشاء</th>
            </tr>
          </thead>

          <tbody>
            ${rows}
          </tbody>

        </table>

      </div>

      <p style="margin-top:12px">
        موعد الإمساك محسوب قبل الفجر بـ
        ${settings.imsakMinutes} دقيقة.
        المواعيد حسابية وقد تختلف عن إعلان رؤية الهلال المحلي.
      </p>
    `;

    updateCountdown();
  }

  // =========================================
  // العداد التنازلي
  // =========================================

  function getNextRamadanEvent() {
    if (!ramadanDays.length) return null;

    const now = Date.now();
    const events = [];

    ramadanDays.forEach(day => {
      const fajr = dateTime(
        day.date,
        day.timings.Fajr
      );

      const maghrib = dateTime(
        day.date,
        day.timings.Maghrib
      );

      if (fajr) {
        const imsak = new Date(
          fajr.getTime() -
          settings.imsakMinutes * 60000
        );

        events.push({
          title: "موعد الإمساك",
          date: day.date,
          time: imsak.getTime(),
          type: "imsak"
        });
      }

      if (maghrib) {
        events.push({
          title: "موعد الإفطار",
          date: day.date,
          time: maghrib.getTime(),
          type: "iftar"
        });
      }
    });

    events.sort((a, b) => a.time - b.time);

    return events.find(event => event.time > now) || null;
  }

  function updateCountdown() {
    const title = $("ramadan-countdown-title");
    const timeElement = $("ramadan-countdown-time");
    const dateElement = $("ramadan-countdown-date");

    if (!title || !timeElement || !dateElement) return;

    if (!ramadanDays.length) {
      title.textContent = "في انتظار تحميل الإمساكية";
      timeElement.textContent = "--:--:--";
      dateElement.textContent = "";
      return;
    }

    const event = getNextRamadanEvent();

    if (!event) {
      title.textContent = "انتهت مواعيد رمضان في الإمساكية";
      timeElement.textContent = "🌙";
      dateElement.textContent = "تقبل الله منا ومنكم صالح الأعمال";
      return;
    }

    const remaining = Math.max(
      0,
      event.time - Date.now()
    );

    const totalSeconds = Math.floor(remaining / 1000);

    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    title.textContent = event.title;

    if (remaining <= 1000) {
      timeElement.textContent = "حان الموعد الآن";
    } else if (days > 0) {
      timeElement.textContent =
        `${days} يوم · ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    } else {
      timeElement.textContent =
        `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    }

    dateElement.textContent =
      "التاريخ: " + event.date;
  }

  // =========================================
  // نظام صوت المدفعين
  // =========================================

  function setAudioStatus(message) {
    const status = $("ramadan-audio-status");

    if (status) {
      status.textContent = message;
    }
  }

  function stopRamadanAudio(type) {
    if (!activeAudio) {
      setAudioStatus("لا يوجد صوت يعمل حاليًا.");
      return;
    }

    if (type && activeAudioType !== type) {
      return;
    }

    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch (error) {}

    activeAudio = null;
    activeAudioType = null;

    setAudioStatus("تم إيقاف الصوت.");
  }

  async function playRamadanAudio(type, automatic) {
    const file = type === "imsak"
      ? IMSAK_FILE
      : IFTAR_FILE;

    const title = type === "imsak"
      ? "مدفع الإمساك"
      : "مدفع الإفطار";

    stopRamadanAudio();

    const audio = new Audio(
      new URL(
        encodeURIComponent(file),
        AUDIO_BASE
      ).href
    );

    audio.preload = "auto";
    audio.volume = 1;

    activeAudio = audio;
    activeAudioType = type;

    audio.addEventListener(
      "ended",
      () => {
        if (activeAudio === audio) {
          activeAudio = null;
          activeAudioType = null;

          setAudioStatus("انتهى " + title + ".");
        }
      },
      { once: true }
    );

    audio.addEventListener(
      "error",
      () => {
        if (activeAudio === audio) {
          activeAudio = null;
          activeAudioType = null;
        }

        setAudioStatus(
          "تعذر تشغيل " + file +
          ". تأكد من وجوده داخل assets/audio."
        );
      },
      { once: true }
    );

    try {
      await audio.play();

      setAudioStatus(
        (automatic ? "بدأ تلقائيًا: " : "معاينة: ") +
        title
      );

      return true;
    } catch (error) {
      console.warn("Ramadan audio playback:", error);

      if (activeAudio === audio) {
        activeAudio = null;
        activeAudioType = null;
      }

      setAudioStatus(
        "لم يسمح الجهاز بالتشغيل. جرّب الضغط على زر التفعيل مرة أخرى."
      );

      return false;
    }
  }

  // =========================================
  // تفعيل صوت المدفعين
  // =========================================

  async function enableRamadanAudio() {
    const button = $("ramadan-enable-iftar-audio");

    if (button) {
      button.disabled = true;
      button.textContent = "⏳ جاري اختبار الصوت...";
    }

    const success = await playRamadanAudio("iftar", false);

    if (button) {
      button.disabled = false;
    }

    if (!success) {
      if (button) {
        button.textContent = "🔊 إعادة محاولة تفعيل الصوت";
      }

      return;
    }

    ramadanAudioEnabled = true;

    try {
      localStorage.setItem(
        AUDIO_ENABLED_KEY,
        "true"
      );
    } catch (error) {}

    if (button) {
      button.textContent = "✅ صوت المدفعين مفعّل";
    }

    setAudioStatus(
      "تم تفعيل الصوت بنجاح. كانت هذه تجربة مدفع الإفطار."
    );

    checkRamadanAudio();
  }

  // =========================================
  // فحص مواعيد المدفعين
  // =========================================

  function checkRamadanAudio() {
    if (
      !ramadanAudioEnabled ||
      !ramadanDays.length ||
      document.hidden
    ) {
      return;
    }

    const now = Date.now();

    for (const day of ramadanDays) {
      const fajr = dateTime(
        day.date,
        day.timings.Fajr
      );

      const maghrib = dateTime(
        day.date,
        day.timings.Maghrib
      );

      if (!fajr || !maghrib) continue;

      const events = [
        {
          type: "imsak",
          time:
            fajr.getTime() -
            settings.imsakMinutes * 60000,
          key: "yaqeen_imsak_cannon_" + day.date
        },
        {
          type: "iftar",
          time: maghrib.getTime(),
          key: "yaqeen_iftar_cannon_" + day.date
        }
      ];

      for (const event of events) {
        if (activeAudio) return;

        let done = false;

        try {
          done =
            localStorage.getItem(event.key) === "done";
        } catch (error) {}

        if (
          !done &&
          !audioAttempted.has(event.key) &&
          now >= event.time &&
          now < event.time + 120000
        ) {
          // منع تكرار المحاولة كل ثانية.
          audioAttempted.add(event.key);

          playRamadanAudio(event.type, true).then(success => {
            if (success) {
              try {
                localStorage.setItem(event.key, "done");
              } catch (error) {}
            }
          });

          return;
        }
      }
    }
  }

  // =========================================
  // الإشعارات
  // =========================================

  async function requestNotifications() {
    const status = $("ramadan-notification-status");

    if (!("Notification" in window)) {
      if (status) {
        status.textContent =
          "الإشعارات غير مدعومة على هذا الجهاز.";
      }

      return;
    }

    try {
      const permission =
        await Notification.requestPermission();

      if (permission === "granted") {
        settings.notificationsEnabled = true;

        const checkbox = $("ramadan-notifications");

        if (checkbox) {
          checkbox.checked = true;
        }

        saveSettings();
        updateNotificationStatus();

      } else if (status) {
        status.textContent =
          "لم يتم السماح بالإشعارات.";
      }

    } catch (error) {
      console.warn("Notification permission:", error);
    }
  }

  function updateNotificationStatus() {
    const status = $("ramadan-notification-status");

    if (!status) return;

    if (!("Notification" in window)) {
      status.textContent = "الإشعارات غير مدعومة.";

    } else if (Notification.permission !== "granted") {
      status.textContent =
        "اضغط السماح بالإشعارات لتفعيل التنبيهات.";

    } else {
      status.textContent =
        settings.notificationsEnabled
          ? "إشعارات رمضان مفعّلة."
          : "الإشعارات مسموح بها لكنها متوقفة.";
    }
  }

  async function sendNotification(title, body, key) {
    if (
      !settings.notificationsEnabled ||
      !("Notification" in window) ||
      Notification.permission !== "granted" ||
      notifiedEvents.has(key)
    ) {
      return;
    }

    notifiedEvents.add(key);

    const options = {
      body,
      icon: "./assets/icon-512 (1).png",
      tag: key,
      dir: "rtl",
      lang: "ar"
    };

    try {
      if ("serviceWorker" in navigator) {
        const registration =
          await navigator.serviceWorker.ready;

        if (
          registration &&
          registration.showNotification
        ) {
          await registration.showNotification(
            title,
            options
          );

          return;
        }
      }

      new Notification(title, options);

    } catch (error) {
      console.warn("Notification error:", error);
    }
  }

  function checkNotifications() {
    if (!ramadanDays.length) return;

    const now = new Date();

    ramadanDays.forEach(day => {
      const fajr = dateTime(
        day.date,
        day.timings.Fajr
      );

      const maghrib = dateTime(
        day.date,
        day.timings.Maghrib
      );

      if (!fajr || !maghrib) return;

      const events = [
        {
          time: new Date(
            fajr.getTime() -
            settings.suhoorMinutes * 60000
          ),
          key: day.date + "-suhoor",
          title: "🍲 تذكير السحور",
          body: "اقترب موعد الفجر. لا تنسَ السحور."
        },
        {
          time: new Date(
            fajr.getTime() -
            settings.imsakMinutes * 60000
          ),
          key: day.date + "-imsak",
          title: "🌙 موعد الإمساك",
          body: "حان موعد الإمساك قبل الفجر."
        },
        {
          time: fajr,
          key: day.date + "-fajr",
          title: "🕌 أذان الفجر",
          body: "حان وقت صلاة الفجر."
        },
        {
          time: maghrib,
          key: day.date + "-iftar",
          title: "💥 مدفع الإفطار",
          body: "حان موعد أذان المغرب والإفطار."
        }
      ];

      events.forEach(event => {
        if (
          now >= event.time &&
          now.getTime() < event.time.getTime() + 60000
        ) {
          sendNotification(
            event.title,
            event.body,
            event.key
          );
        }
      });
    });
  }

  // =========================================
  // تشغيل العدادات والمؤقتات
  // =========================================

  function startTimers() {
    if (notificationTimer) {
      clearInterval(notificationTimer);
    }

    if (audioTimer) {
      clearInterval(audioTimer);
    }

    if (countdownTimer) {
      clearInterval(countdownTimer);
    }

    checkNotifications();
    checkRamadanAudio();
    updateCountdown();

    notificationTimer = setInterval(
      checkNotifications,
      15000
    );

    audioTimer = setInterval(
      checkRamadanAudio,
      1000
    );

    countdownTimer = setInterval(
      updateCountdown,
      1000
    );
  }

  // =========================================
  // تحديد الموقع
  // =========================================

  async function detectLocationOrUseCache() {
    if (readSavedLocation()) {
      return true;
    }

    if (locationData) {
      return true;
    }

    if (navigator.geolocation) {
      const coords = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          resolve,
          reject,
          {
            enableHighAccuracy: false,
            timeout: 12000,
            maximumAge: 600000
          }
        );
      });

      setCoordinates(
        coords.coords.latitude,
        coords.coords.longitude,
        timeZone
      );

      return true;
    }

    return false;
  }

  // =========================================
  // تشغيل نظام رمضان
  // =========================================

  async function init() {
    if (loading) return;

    loading = true;

    loadSettings();
    createInterface();

    const status = $("ramadan-status");

    try {
      // فتح الإمساكية المحفوظة أولًا.

      if (loadCalendarCacheAnyLocation()) {
        renderCalendar();
        bindSettings();
        startTimers();

        if (status) {
          status.textContent =
            "تم فتح الإمساكية المحفوظة على الجهاز — تعمل دون إنترنت.";
        }
      }

      if (!navigator.onLine) {
        if (!ramadanDays.length) {
          throw new Error(
            "لا توجد إمساكية محفوظة. افتح التطبيق بالإنترنت مرة واحدة لتنزيل الإمساكية."
          );
        }

        return;
      }

      await detectLocationOrUseCache();

      if (!locationData) {
        throw new Error("تعذر تحديد الموقع");
      }

      calendarYear = new Date().getFullYear();

      const today = getLocalDate(new Date());

      if (loadCalendarCacheForCurrentLocation()) {
        renderCalendar();
        startTimers();

        if (status) {
          status.textContent =
            "الإمساكية محفوظة ومحدّثة حسب موقعك.";
        }
      }

      let targetYear = calendarYear;

      let result = await fetchRamadanCalendar(
        targetYear
      );

      const lastDay = result.days[result.days.length - 1];

      if (lastDay && lastDay.date < today) {
        targetYear = calendarYear + 1;

        result = await fetchRamadanCalendar(
          targetYear
        );
      }

      calendarYear = targetYear;
      ramadanHijriYear = result.hijriYear;
      ramadanDays = result.days;

      saveCalendar();
      renderCalendar();
      startTimers();

      if (status) {
        status.textContent =
          "تم تحديث الإمساكية وحفظها على الجهاز للعمل دون إنترنت 🌙";
      }

    } catch (error) {
      console.warn(
        "Ramadan initialization:",
        error
      );

      if (status) {
        status.textContent = ramadanDays.length
          ? "تعمل الإمساكية المحفوظة دون إنترنت. تعذر التحديث الآن."
          : error.message || "تعذر تحميل الإمساكية.";
      }

      if (!ramadanDays.length) {
        const calendar = $("ramadan-calendar");

        if (calendar) {
          calendar.innerHTML =
            "<p>لا توجد إمساكية محفوظة بعد. يلزم تنزيلها أول مرة مع توفر الإنترنت.</p>";
        }
      }

    } finally {
      loading = false;
    }
  }

  // =========================================
  // متابعة التطبيق عند العودة من الخلفية
  // =========================================

  document.addEventListener(
    "visibilitychange",
    () => {
      if (!document.hidden) {
        checkNotifications();
        checkRamadanAudio();
        updateCountdown();
      }
    }
  );

  window.addEventListener(
    "online",
    () => {
      if (!loading) {
        init();
      }
    }
  );

  // =========================================
  // بدء التشغيل
  // =========================================

  function boot() {
    loadSettings();
    createInterface();
    init();
  }

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      boot,
      { once: true }
    );

  } else {
    boot();
  }

})();
