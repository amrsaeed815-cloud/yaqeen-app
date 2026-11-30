
(function () {
  "use strict";

  // =========================================
  // يَقِين - نظام رمضان
  // إصلاح الموقع والإمساكية والأصوات والتنبيهات
  // =========================================

  const API = "https://api.aladhan.com/v1";
  const METHOD = 5;

  const CACHE_KEY = "yaqeen_ramadan_calendar_v2";
  const SETTINGS_KEY = "yaqeen_ramadan_settings_v1";

  const LOCATION_KEY = "yaqeen_prayer_location_v1";
  const PRAYER_CACHE_KEY = "yaqeen_prayer_times_v3";

  const HIJRI_MONTH = 9;
  const RAMADAN_YEAR = 2027;

  const AUDIO_BASE = new URL(
    "./assets/audio/",
    document.baseURI
  ).href;

  const IFTAR_FILE = "iftar-cannon.mp3";
  const IMSAK_FILE = "imsak-cannon.mp3";

  const SUHOOR_DEFAULT = 30;
  const IMSAK_DEFAULT = 10;

  let location = null;
  let timeZone = null;

  let ramadanDays = [];
  let ramadanHijriYear = null;
  let calendarYear = RAMADAN_YEAR;

  let loading = false;
  let countdownTimer = null;
  let notificationTimer = null;
  let audioTimer = null;

  let ramadanAudioEnabled = false;
  let activeRamadanAudio = null;
  let activeRamadanAudioType = null;

  let settings = {
    suhoorMinutes: SUHOOR_DEFAULT,
    imsakMinutes: IMSAK_DEFAULT,
    notificationsEnabled: false
  };

  let notifiedEvents = new Set();

  // =========================================
  // أدوات عامة
  // =========================================

  function getElement(id) {
    return document.getElementById(id);
  }

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, function (char) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
      }[char];
    });
  }

  function getLocalDate(date) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);

    const values = {};

    parts.forEach(function (part) {
      if (part.type !== "literal") {
        values[part.type] = part.value;
      }
    });

    return (
      values.year + "-" +
      values.month + "-" +
      values.day
    );
  }

  function gregorianDateToISO(value) {
    const parts = String(value || "").split("-");

    if (parts.length !== 3) return null;

    // AlAdhan يعيد التاريخ DD-MM-YYYY
    return (
      parts[2] + "-" +
      parts[1] + "-" +
      parts[0]
    );
  }

  function dateTime(dateString, timeString) {
    const match = String(timeString || "").match(
      /^(\d{1,2}):(\d{2})/
    );

    if (!match) return null;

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
        timeZone: timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23"
      }).formatToParts(new Date(guess));

      const values = {};

      formatted.forEach(function (part) {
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
    if (!value) return "--:--";

    const match = String(value).match(
      /^(\d{1,2}):(\d{2})/
    );

    if (!match) return "--:--";

    const hour = Number(match[1]);

    return (
      pad(hour % 12 || 12) +
      ":" + match[2] +
      " " +
      (hour < 12 ? "صباحًا" : "مساءً")
    );
  }

  function formatDuration(milliseconds) {
    const seconds = Math.max(
      0,
      Math.floor(milliseconds / 1000)
    );

    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remaining = seconds % 60;

    if (days > 0) {
      return (
        days + " يوم " +
        pad(hours) + ":" +
        pad(minutes) + ":" +
        pad(remaining)
      );
    }

    return (
      pad(hours) + ":" +
      pad(minutes) + ":" +
      pad(remaining)
    );
  }

  // =========================================
  // الإعدادات
  // =========================================

  function loadSettings() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(SETTINGS_KEY) || "null"
      );

      if (!saved) return;

      if (saved.suhoorMinutes !== undefined) {
        settings.suhoorMinutes = Math.min(
          120,
          Math.max(5, Number(saved.suhoorMinutes) || SUHOOR_DEFAULT)
        );
      }

      if (saved.imsakMinutes !== undefined) {
        settings.imsakMinutes = Math.min(
          60,
          Math.max(1, Number(saved.imsakMinutes) || IMSAK_DEFAULT)
        );
      }

      settings.notificationsEnabled =
        saved.notificationsEnabled === true;

    } catch (error) {
      console.warn("Ramadan settings error:", error);
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify(settings)
      );
    } catch (error) {
      console.warn("Ramadan settings save error:", error);
    }
  }

  // =========================================
  // تحديد الموقع
  // =========================================

  function useCoordinates(latitude, longitude) {
    const lat = Number(latitude);
    const lon = Number(longitude);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      throw new Error("Invalid coordinates");
    }

    location = {
      latitude: lat,
      longitude: lon
    };

    timeZone =
      Intl.DateTimeFormat().resolvedOptions().timeZone ||
      "UTC";
  }

  function detectLocation() {
    return new Promise(function (resolve, reject) {
      // أولًا: قراءة الموقع الذي حفظه نظام الصلاة
      try {
        const savedLocation = JSON.parse(
          localStorage.getItem(LOCATION_KEY) || "null"
        );

        if (
          savedLocation &&
          Number.isFinite(Number(savedLocation.latitude)) &&
          Number.isFinite(Number(savedLocation.longitude))
        ) {
          useCoordinates(
            savedLocation.latitude,
            savedLocation.longitude
          );

          resolve();
          return;
        }
      } catch (error) {
        console.warn("Prayer location error:", error);
      }

      // ثانيًا: قراءة الموقع من مواقيت الصلاة المحفوظة
      try {
        const cached = JSON.parse(
          localStorage.getItem(PRAYER_CACHE_KEY) || "null"
        );

        if (
          cached &&
          Number.isFinite(Number(cached.latitude)) &&
          Number.isFinite(Number(cached.longitude))
        ) {
          useCoordinates(
            cached.latitude,
            cached.longitude
          );

          resolve();
          return;
        }
      } catch (error) {
        console.warn("Prayer cache location error:", error);
      }

      // ثالثًا: تحديد الموقع من الهاتف
      if (!navigator.geolocation) {
        reject(new Error("Geolocation unavailable"));
        return;
      }

      navigator.geolocation.getCurrentPosition(
        function (position) {
          try {
            useCoordinates(
              position.coords.latitude,
              position.coords.longitude
            );

            resolve();
          } catch (error) {
            reject(error);
          }
        },

        function (error) {
          reject(error);
        },

        {
          enableHighAccuracy: false,
          timeout: 15000,
          maximumAge: 600000
        }
      );
    });
  }

  // =========================================
  // الاتصال بخدمة المواقيت
  // =========================================

  async function requestAPI(url) {
    const response = await fetch(url, {
      cache: "no-store"
    });

    if (!response.ok) {
      throw new Error("API error: " + response.status);
    }

    const result = await response.json();

    if (result.code !== 200 || result.data === undefined) {
      throw new Error("Invalid API response");
    }

    return result.data;
  }

  function getLocationParams() {
    return new URLSearchParams({
      latitude: String(location.latitude),
      longitude: String(location.longitude),
      method: String(METHOD),
      timezonestring: timeZone,
      latitudeAdjustmentMethod: "3"
    }).toString();
  }

  // =========================================
  // السنة الهجرية
  // =========================================

  async function getRamadanHijriYear(year) {
    const result = await requestAPI(
      API + "/islamicYearFromGregorianForRamadan/" + year
    );

    const hijriYear = Number(result);

    if (!Number.isInteger(hijriYear)) {
      throw new Error("Invalid Hijri year");
    }

    return hijriYear;
  }

  // =========================================
  // جلب إمساكية رمضان
  // =========================================

  async function fetchRamadanCalendar(year) {
    const hijriYear = await getRamadanHijriYear(year);

    // الترتيب الصحيح: الشهر الهجري ثم السنة الهجرية
    const url =
      API +
      "/hijriCalendar/" +
      HIJRI_MONTH +
      "/" +
      hijriYear +
      "?" +
      getLocationParams();

    const data = await requestAPI(url);

    if (!Array.isArray(data) || !data.length) {
      throw new Error("Ramadan calendar is empty");
    }

    const days = data
      .filter(function (item) {
        return (
          item.date &&
          item.date.hijri &&
          item.date.gregorian &&
          Number(item.date.hijri.month.number) === HIJRI_MONTH &&
          item.timings
        );
      })
      .map(function (item) {
        const isoDate = gregorianDateToISO(
          item.date.gregorian.date
        );

        if (!isoDate) return null;

        return {
          hijriDay: Number(item.date.hijri.day),
          hijriDate: item.date.hijri.date,
          gregorianDate: item.date.gregorian.date,
          date: isoDate,
          timings: item.timings
        };
      })
      .filter(function (day) {
        return (
          day &&
          day.hijriDay >= 1 &&
          day.timings.Fajr &&
          day.timings.Maghrib
        );
      })
      .sort(function (a, b) {
        return a.hijriDay - b.hijriDay;
      });

    if (days.length < 29) {
      throw new Error("Incomplete Ramadan calendar");
    }

    return {
      hijriYear: hijriYear,
      gregorianYear: year,
      days: days
    };
  }

  // =========================================
  // التخزين المؤقت
  // =========================================

  function saveCalendar() {
    try {
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({
          latitude: location.latitude,
          longitude: location.longitude,
          timeZone: timeZone,
          hijriYear: ramadanHijriYear,
          gregorianYear: calendarYear,
          days: ramadanDays
        })
      );
    } catch (error) {
      console.warn("Ramadan cache save error:", error);
    }
  }

  function loadCalendarCache() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(CACHE_KEY) || "null"
      );

      if (
        !saved ||
        !Array.isArray(saved.days) ||
        saved.days.length < 29 ||
        !saved.hijriYear ||
        saved.gregorianYear !== calendarYear ||
        !Number.isFinite(Number(saved.latitude)) ||
        !Number.isFinite(Number(saved.longitude))
      ) {
        return false;
      }

      const distance =
        Math.abs(saved.latitude - location.latitude) +
        Math.abs(saved.longitude - location.longitude);

      if (distance > 0.01 || saved.timeZone !== timeZone) {
        return false;
      }

      ramadanDays = saved.days;
      ramadanHijriYear = saved.hijriYear;

      return true;

    } catch (error) {
      return false;
    }
  }

  // =========================================
  // إنشاء الواجهة
  // =========================================

  function createInterface() {
    const section = getElement("ramadan");
    const calendarCard = getElement("ramadan-calendar");

    if (!section || !calendarCard) return;

    if (!getElement("ramadan-status")) {
      const status = document.createElement("p");

      status.id = "ramadan-status";
      status.className = "ramadan-status";
      status.textContent = "جاري تجهيز إمساكية رمضان...";

      calendarCard.parentElement.insertBefore(
        status,
        calendarCard
      );
    }

    if (!getElement("ramadan-countdown")) {
      const countdown = document.createElement("div");

      countdown.id = "ramadan-countdown";
      countdown.className = "content-card";

      countdown.innerHTML = `
        <h3 id="ramadan-event-title">🌙 العد التنازلي</h3>

        <div id="ramadan-event-timer"
          style="font-size:30px;font-weight:bold;text-align:center;padding:15px">
          --:--:--
        </div>

        <p id="ramadan-event-description" style="text-align:center">
          جاري حساب الموعد القادم
        </p>

        <div style="text-align:center;margin:12px 0">

          <button type="button"
            id="ramadan-enable-iftar-audio"
            class="feature-card">
            🔊 تفعيل صوت المدفعين
          </button>

          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:10px">

            <button type="button"
              id="ramadan-preview-iftar"
              class="feature-card">
              ▶ معاينة مدفع الإفطار
            </button>

            <button type="button"
              id="ramadan-stop-iftar"
              class="feature-card">
              ■ إيقاف الإفطار
            </button>

            <button type="button"
              id="ramadan-preview-imsak"
              class="feature-card">
              ▶ معاينة مدفع الإمساك
            </button>

            <button type="button"
              id="ramadan-stop-imsak"
              class="feature-card">
              ■ إيقاف الإمساك
            </button>

          </div>

          <p id="ramadan-audio-status" style="font-size:13px">
            فعّل الصوت وجرب المدفع
          </p>
        </div>
      `;

      calendarCard.parentElement.parentElement.insertBefore(
        countdown,
        calendarCard.parentElement
      );
    }

    if (!getElement("ramadan-settings")) {
      const settingsCard = document.createElement("div");

      settingsCard.id = "ramadan-settings";
      settingsCard.className = "content-card";

      settingsCard.innerHTML = `
        <h3>⚙️ إعدادات تنبيهات رمضان</h3>

        <label for="ramadan-imsak-minutes">
          التنبيه قبل الإمساك بـ
        </label>

        <input
          type="number"
          id="ramadan-imsak-minutes"
          min="1"
          max="60"
          value="${settings.imsakMinutes}"
        >

        <span>دقيقة</span>

        <br><br>

        <label>
          <input
            type="checkbox"
            id="ramadan-notifications"
            ${settings.notificationsEnabled ? "checked" : ""}
          >
          تفعيل تنبيهات رمضان
        </label>

        <br><br>

        <button type="button"
          id="ramadan-notification-permission"
          class="feature-card">
          🔔 السماح بالإشعارات
        </button>

        <p id="ramadan-notification-status">
          التنبيهات تعمل عند فتح التطبيق والسماح بالإشعارات
        </p>
      `;

      section.appendChild(settingsCard);
    }

    const suhoorInput = getElement("suhoor-minutes");

    if (suhoorInput) {
      suhoorInput.value = settings.suhoorMinutes;
    }

    const imsakInput = getElement("ramadan-imsak-minutes");

    if (imsakInput) {
      imsakInput.value = settings.imsakMinutes;
    }

    bindSettings();
  }

  // =========================================
  // ربط الإعدادات
  // =========================================

  function bindSettings() {
    const suhoor = getElement("suhoor-minutes");
    const imsak = getElement("ramadan-imsak-minutes");
    const notifications = getElement("ramadan-notifications");

    const permissionButton = getElement(
      "ramadan-notification-permission"
    );

    const audioButton = getElement("ramadan-enable-iftar-audio");
    const previewIftar = getElement("ramadan-preview-iftar");
    const stopIftar = getElement("ramadan-stop-iftar");
    const previewImsak = getElement("ramadan-preview-imsak");
    const stopImsak = getElement("ramadan-stop-imsak");

    if (audioButton && !audioButton.dataset.bound) {
      audioButton.dataset.bound = "true";

      audioButton.addEventListener("click", enableRamadanAudio);
    }

    if (previewIftar && !previewIftar.dataset.bound) {
      previewIftar.dataset.bound = "true";

      previewIftar.addEventListener("click", function () {
        playRamadanAudio("iftar", false);
      });
    }

    if (stopIftar && !stopIftar.dataset.bound) {
      stopIftar.dataset.bound = "true";

      stopIftar.addEventListener("click", function () {
        stopRamadanAudio("iftar");
      });
    }

    if (previewImsak && !previewImsak.dataset.bound) {
      previewImsak.dataset.bound = "true";

      previewImsak.addEventListener("click", function () {
        playRamadanAudio("imsak", false);
      });
    }

    if (stopImsak && !stopImsak.dataset.bound) {
      stopImsak.dataset.bound = "true";

      stopImsak.addEventListener("click", function () {
        stopRamadanAudio("imsak");
      });
    }

    if (suhoor && !suhoor.dataset.bound) {
      suhoor.dataset.bound = "true";

      suhoor.addEventListener("change", function () {
        settings.suhoorMinutes = Math.min(
          120,
          Math.max(5, Number(this.value) || SUHOOR_DEFAULT)
        );

        this.value = settings.suhoorMinutes;

        saveSettings();
        updateCountdown();
      });
    }

    if (imsak && !imsak.dataset.bound) {
      imsak.dataset.bound = "true";

      imsak.addEventListener("change", function () {
        settings.imsakMinutes = Math.min(
          60,
          Math.max(1, Number(this.value) || IMSAK_DEFAULT)
        );

        this.value = settings.imsakMinutes;

        saveSettings();
      });
    }

    if (notifications && !notifications.dataset.bound) {
      notifications.dataset.bound = "true";

      notifications.addEventListener("change", function () {
        settings.notificationsEnabled = this.checked;
        saveSettings();
        updateNotificationStatus();
      });
    }

    if (permissionButton && !permissionButton.dataset.bound) {
      permissionButton.dataset.bound = "true";

      permissionButton.addEventListener(
        "click",
        requestNotifications
      );
    }

    updateNotificationStatus();
  }

  // =========================================
  // عرض الإمساكية
  // =========================================

  function renderCalendar() {
    const container = getElement("ramadan-calendar");

    if (!container || !ramadanDays.length) return;

    const today = getLocalDate(new Date());

    const rows = ramadanDays.map(function (day) {
      const isToday = day.date === today;

      return `
        <tr ${isToday ? 'class="ramadan-today"' : ""}>
          <td>${day.hijriDay}</td>
          <td>${escapeHTML(day.gregorianDate)}</td>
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
      <div class="ramadan-table-wrapper"
        style="overflow-x:auto;width:100%">

        <table class="ramadan-table"
          style="width:100%;border-collapse:collapse;min-width:650px">

          <thead>
            <tr>
              <th>اليوم</th>
              <th>التاريخ</th>
              <th>الفجر</th>
              <th>الشروق</th>
              <th>الظهر</th>
              <th>العصر</th>
              <th>الإفطار</th>
              <th>العشاء</th>
            </tr>
          </thead>

          <tbody>${rows}</tbody>
        </table>
      </div>

      <p style="margin-top:12px">
        الإمساك قبل الفجر بـ ${settings.imsakMinutes} دقيقة.
        المواعيد حسابية وقد تختلف عن إعلان رؤية الهلال المحلي.
      </p>
    `;
  }

  // =========================================
  // العد التنازلي
  // =========================================

  function getUpcomingEvent() {
    const now = new Date();
    const events = [];

    ramadanDays.forEach(function (day) {
      const fajr = dateTime(day.date, day.timings.Fajr);
      const maghrib = dateTime(day.date, day.timings.Maghrib);

      if (!fajr || !maghrib) return;

      if (fajr > now) {
        events.push({
          time: fajr,
          title: "🌙 موعد السحور والفجر",
          description: "استعد للسحور وصلاة الفجر"
        });
      }

      if (maghrib > now) {
        events.push({
          time: maghrib,
          title: "💥 مدفع الإفطار",
          description: "اقترب موعد أذان المغرب والإفطار"
        });
      }
    });

    events.sort(function (a, b) {
      return a.time - b.time;
    });

    return events[0] || null;
  }

  function updateCountdown() {
    if (!ramadanDays.length) return;

    const now = new Date();
    const firstDay = ramadanDays[0];

    const firstFajr = dateTime(
      firstDay.date,
      firstDay.timings.Fajr
    );

    const today = getLocalDate(now);

    const currentDay = ramadanDays.find(function (day) {
      return day.date === today;
    });

    let event;

    if (!currentDay && firstFajr && now < firstFajr) {
      event = {
        time: firstFajr,
        title: "🌙 اقترب رمضان",
        description: "باقي على بداية أول يوم من رمضان"
      };
    } else {
      event = getUpcomingEvent();
    }

    const title = getElement("ramadan-event-title");
    const timer = getElement("ramadan-event-timer");
    const description = getElement("ramadan-event-description");

    if (!event) {
      if (title) title.textContent = "🌙 انتهى رمضان";
      if (timer) timer.textContent = "تقبل الله منا ومنكم";
      if (description) description.textContent = "كل عام وأنتم بخير";
      return;
    }

    if (title) title.textContent = event.title;

    if (timer) {
      timer.textContent = formatDuration(
        event.time.getTime() - now.getTime()
      );
    }

    if (description) {
      description.textContent = event.description;
    }
  }

  // =========================================
  // الصوت
  // =========================================

  function setAudioStatus(message) {
    const status = getElement("ramadan-audio-status");

    if (status) {
      status.textContent = message;
    }
  }

  function stopRamadanAudio(type) {
    if (!activeRamadanAudio) {
      setAudioStatus("لا يوجد صوت يعمل حاليًا.");
      return;
    }

    if (type && activeRamadanAudioType !== type) {
      setAudioStatus(
        type === "iftar"
          ? "لا يوجد صوت مدفع إفطار يعمل حاليًا."
          : "لا يوجد صوت مدفع إمساك يعمل حاليًا."
      );
      return;
    }

    try {
      activeRamadanAudio.pause();
      activeRamadanAudio.currentTime = 0;
    } catch (error) {
      console.warn("Audio stop error:", error);
    }

    activeRamadanAudio = null;
    activeRamadanAudioType = null;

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
      new URL(encodeURIComponent(file), AUDIO_BASE).href
    );

    audio.preload = "auto";
    audio.volume = 1;

    activeRamadanAudio = audio;
    activeRamadanAudioType = type;

    audio.addEventListener("ended", function () {
      if (activeRamadanAudio === audio) {
        activeRamadanAudio = null;
        activeRamadanAudioType = null;
        setAudioStatus("انتهى " + title + ".");
      }
    }, { once: true });

    audio.addEventListener("error", function () {
      if (activeRamadanAudio === audio) {
        activeRamadanAudio = null;
        activeRamadanAudioType = null;
      }

      setAudioStatus(
        "تعذر تشغيل " + file +
        ". تأكد من وجوده داخل assets/audio."
      );
    }, { once: true });

    try {
      await audio.play();

      setAudioStatus(
        (automatic ? "بدأ تلقائيًا: " : "معاينة: ") +
        title + " 🔊"
      );

      return true;

    } catch (error) {
      console.warn("Audio playback error:", error);

      if (activeRamadanAudio === audio) {
        activeRamadanAudio = null;
        activeRamadanAudioType = null;
      }

      setAudioStatus(
        "تعذر التشغيل. اضغط تفعيل الصوت ثم جرّب المعاينة."
      );

      return false;
    }
  }

  function enableRamadanAudio() {
    ramadanAudioEnabled = true;

    const button = getElement("ramadan-enable-iftar-audio");

    if (button) {
      button.textContent = "✅ صوت المدفعين مفعّل";
    }

    setAudioStatus(
      "تم تفعيل نظام المدفعين. يجب إبقاء صفحة يقين مفتوحة للسماح بالتشغيل التلقائي."
    );

    checkRamadanAudio();
  }

  // =========================================
  // فحص مواعيد المدفعين
  // =========================================

  function checkRamadanAudio() {
    if (!ramadanAudioEnabled || !ramadanDays.length) return;

    const now = Date.now();

    for (const day of ramadanDays) {
      const fajr = dateTime(day.date, day.timings.Fajr);
      const maghrib = dateTime(day.date, day.timings.Maghrib);

      if (!fajr || !maghrib) continue;

      const events = [
        {
          type: "imsak",
          time: fajr.getTime() - settings.imsakMinutes * 60000,
          key: "yaqeen_imsak_cannon_" + day.date
        },
        {
          type: "iftar",
          time: maghrib.getTime(),
          key: "yaqeen_iftar_cannon_" + day.date
        }
      ];

      for (const event of events) {
        if (activeRamadanAudio) return;

        let alreadyPlayed = false;

        try {
          alreadyPlayed =
            localStorage.getItem(event.key) === "done";
        } catch (error) {
          console.warn(error);
        }

        if (
          !alreadyPlayed &&
          now >= event.time &&
          now < event.time + 60000
        ) {
          playRamadanAudio(event.type, true).then(function (success) {
            if (success) {
              try {
                localStorage.setItem(event.key, "done");
              } catch (error) {
                console.warn("Audio storage error:", error);
              }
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
    const status = getElement("ramadan-notification-status");

    if (!("Notification" in window)) {
      if (status) {
        status.textContent = "المتصفح لا يدعم الإشعارات.";
      }
      return;
    }

    try {
      const permission = await Notification.requestPermission();

      if (permission === "granted") {
        settings.notificationsEnabled = true;

        const checkbox = getElement("ramadan-notifications");

        if (checkbox) checkbox.checked = true;

        saveSettings();

        if (status) {
          status.textContent = "تم السماح بإشعارات رمضان.";
        }

        updateNotificationStatus();

      } else {
        if (status) {
          status.textContent = "لم يتم السماح بالإشعارات.";
        }
      }

    } catch (error) {
      console.error("Notification permission error:", error);
    }
  }

  function updateNotificationStatus() {
    const status = getElement("ramadan-notification-status");

    if (!status) return;

    if (!("Notification" in window)) {
      status.textContent = "الإشعارات غير مدعومة.";
      return;
    }

    if (Notification.permission !== "granted") {
      status.textContent = "اضغط السماح بالإشعارات لتفعيل التنبيهات.";
      return;
    }

    status.textContent = settings.notificationsEnabled
      ? "إشعارات رمضان مفعّلة."
      : "الإشعارات مسموح بها لكنها متوقفة.";
  }

  async function sendNotification(title, body, key) {
    if (
      !settings.notificationsEnabled ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    ) {
      return;
    }

    if (notifiedEvents.has(key)) return;

    notifiedEvents.add(key);

    try {
      const options = {
        body: body,
        icon: "./assets/icon-512 (1).png",
        tag: key,
        dir: "rtl",
        lang: "ar"
      };

      if ("serviceWorker" in navigator) {
        try {
          const registration = await navigator.serviceWorker.ready;

          if (registration && registration.showNotification) {
            await registration.showNotification(title, options);
            return;
          }
        } catch (error) {
          console.warn("Service worker notification error:", error);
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

    ramadanDays.forEach(function (day) {
      const fajr = dateTime(day.date, day.timings.Fajr);
      const maghrib = dateTime(day.date, day.timings.Maghrib);

      if (!fajr || !maghrib) return;

      const imsakTime = new Date(
        fajr.getTime() - settings.imsakMinutes * 60000
      );

      const suhoorTime = new Date(
        fajr.getTime() - settings.suhoorMinutes * 60000
      );

      const events = [
        {
          time: suhoorTime,
          key: day.date + "-suhoor",
          title: "🍲 تذكير السحور",
          body: "اقترب موعد الفجر. لا تنسَ السحور."
        },
        {
          time: imsakTime,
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

      events.forEach(function (event) {
        if (
          now >= event.time &&
          now < new Date(event.time.getTime() + 60000)
        ) {
          sendNotification(
            event.title,
            event.body,
            event.key
          );
        }
      });
    });

    if (notifiedEvents.size > 100) {
      const today = getLocalDate(now);

      notifiedEvents = new Set(
        Array.from(notifiedEvents).filter(function (key) {
          return key.startsWith(today);
        })
      );
    }
  }

  // =========================================
  // تشغيل المؤقتات
  // =========================================

  function startTimers() {
    if (countdownTimer) clearInterval(countdownTimer);
    if (notificationTimer) clearInterval(notificationTimer);
    if (audioTimer) clearInterval(audioTimer);

    updateCountdown();
    checkNotifications();
    checkRamadanAudio();

    countdownTimer = setInterval(function () {
      updateCountdown();
    }, 1000);

    notificationTimer = setInterval(function () {
      checkNotifications();
    }, 15000);

    audioTimer = setInterval(function () {
      checkRamadanAudio();
    }, 1000);
  }

  // =========================================
  // العودة للتطبيق
  // =========================================

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      updateCountdown();
      checkNotifications();
      checkRamadanAudio();
    }
  });

  window.addEventListener("online", function () {
    if (location && !ramadanDays.length) {
      init();
    }
  });

  // =========================================
  // تحميل النظام
  // =========================================

  async function init() {
    if (loading) return;

    loading = true;

    try {
      loadSettings();
      createInterface();

      const status = getElement("ramadan-status");

      if (status) {
        status.textContent = "جاري تحديد موقعك...";
      }

      await detectLocation();

      if (status) {
        status.textContent = "جاري تحميل إمساكية رمضان...";
      }

      const today = getLocalDate(new Date());

      calendarYear = RAMADAN_YEAR;

      let hasCache = loadCalendarCache();

      if (!hasCache) {
        let result = await fetchRamadanCalendar(calendarYear);

        if (
          result.days[0] &&
          result.days[0].date < today
        ) {
          calendarYear = new Date().getFullYear() + 1;

          result = await fetchRamadanCalendar(calendarYear);
        }

        ramadanHijriYear = result.hijriYear;
        ramadanDays = result.days;

        saveCalendar();
      }

      renderCalendar();
      startTimers();

      if (status) {
        status.textContent =
          "تم تحميل إمساكية رمضان حسب موقعك بنجاح 🌙";
      }

      console.log(
        "Yaqeen Ramadan loaded:",
        ramadanDays.length,
        "days",
        "Hijri year:",
        ramadanHijriYear
      );

    } catch (error) {
      console.error("Ramadan initialization error:", error);

      const status = getElement("ramadan-status");

      if (status) {
        status.textContent =
          "تعذر تحميل الإمساكية. تحقق من الإنترنت والموقع ثم أعد المحاولة.";
      }

      const calendar = getElement("ramadan-calendar");

      if (calendar && !ramadanDays.length) {
        calendar.innerHTML =
          "<p>تعذر تحميل الإمساكية حاليًا.</p>";
      }

    } finally {
      loading = false;
    }
  }

  // =========================================
  // بدء التشغيل
  // =========================================

  function boot() {
    createInterface();
    init();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, {
      once: true
    });
  } else {
    boot();
  }

})();
