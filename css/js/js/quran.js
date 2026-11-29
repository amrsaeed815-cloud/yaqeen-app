(function () {
  "use strict";

  // ==========================================
  // يقين - القرآن الكريم
  // تصميم احترافي + قراءة + استماع + حفظ دون إنترنت
  // ==========================================

  const API = "https://mp3quran.net/api/v3";
  const TEXT_API = "https://quran-json.risanb.com/text/uthmani/chapters";

  const DB_NAME = "yaqeen-quran-offline";
  const DB_VERSION = 1;
  const TEXT_STORE = "texts";
  const AUDIO_STORE = "audio";
  const META_STORE = "meta";

  const surahNames = [
    "الفاتحة","البقرة","آل عمران","النساء","المائدة","الأنعام","الأعراف","الأنفال","التوبة","يونس",
    "هود","يوسف","الرعد","إبراهيم","الحجر","النحل","الإسراء","الكهف","مريم","طه",
    "الأنبياء","الحج","المؤمنون","النور","الفرقان","الشعراء","النمل","القصص","العنكبوت","الروم",
    "لقمان","السجدة","الأحزاب","سبأ","فاطر","يس","الصافات","ص","الزمر","غافر",
    "فصلت","الشورى","الزخرف","الدخان","الجاثية","الأحقاف","محمد","الفتح","الحجرات","ق",
    "الذاريات","الطور","النجم","القمر","الرحمن","الواقعة","الحديد","المجادلة","الحشر","الممتحنة",
    "الصف","الجمعة","المنافقون","التغابن","الطلاق","التحريم","الملك","القلم","الحاقة","المعارج",
    "نوح","الجن","المزمل","المدثر","القيامة","الإنسان","المرسلات","النبأ","النازعات","عبس",
    "التكوير","الانفطار","المطففين","الانشقاق","البروج","الطارق","الأعلى","الغاشية","الفجر","البلد",
    "الشمس","الليل","الضحى","الشرح","التين","العلق","القدر","البينة","الزلزلة","العاديات",
    "القارعة","التكاثر","العصر","الهمزة","الفيل","قريش","الماعون","الكوثر","الكافرون","النصر",
    "المسد","الإخلاص","الفلق","الناس"
  ];

  const readers = {
    mishary: ["مشاري راشد العفاسي","مشاري العفاسي","Mishary Rashid Alafasy"],
    husary: ["محمود خليل الحصري","الحصري","Mahmoud Khalil Al-Hussary"],
    abdulbasit: ["عبدالباسط عبدالصمد","عبد الباسط عبد الصمد","Abdul Basit Abdul Samad"],
    sudais: ["عبدالرحمن السديس","عبد الرحمن السديس","Abdurrahman As-Sudais"],
    minshawi: ["محمد صديق المنشاوي","محمد صديق المنشاوى","Mohamed Siddiq El-Minshawi"],
    shuraim: ["سعود الشريم","Saud Al-Shuraim"],
    ajamy: ["أحمد بن علي العجمي","احمد العجمي","Ahmed Al-Ajmi"],
    jibreel: ["محمد جبريل","Mohamed Jebreel"],
    ayoub: ["محمد أيوب","محمد ايوب","Mohammad Ayyub"],
    hudhaify: ["علي الحذيفي","علي بن عبدالرحمن الحذيفي","Ali Al-Hudhaify"],
    abdulrahman_mossad: ["عبدالرحمن مسعد","عبد الرحمن مسعد","Abdulrahman Mossad"]
  };

  const mossadSurahs = {
    32: "https://download.tvquran.com/download/recitations/372/303/032.mp3",
    73: "https://download.tvquran.com/download/recitations/372/303/073.mp3",
    78: "https://download.tvquran.com/download/recitations/372/303/078.mp3",
    87: "https://download.tvquran.com/download/recitations/372/303/087.mp3",
    88: "https://download.tvquran.com/download/recitations/372/303/088.mp3",
    100: "https://download.tvquran.com/download/recitations/372/303/100.mp3",
    107: "https://download.tvquran.com/download/recitations/372/303/107.mp3"
  };

  const surahList = document.getElementById("surah-list");
  const readerSelect = document.getElementById("quran-reader");

  if (!surahList || !readerSelect) {
    console.error("يقين: عناصر قسم القرآن غير موجودة");
    return;
  }

  let status = document.getElementById("quran-status");
  let audio = document.getElementById("quran-audio");
  let reader = document.getElementById("quran-text");

  if (!status) {
    status = document.createElement("p");
    status.id = "quran-status";
    surahList.before(status);
  }

  if (!audio) {
    audio = document.createElement("audio");
    audio.id = "quran-audio";
    audio.controls = true;
    audio.preload = "metadata";
    surahList.after(audio);
  }

  if (!reader) {
    reader = document.createElement("div");
    reader.id = "quran-text";
    audio.after(reader);
  }

  // ==========================================
  // التصميم الاحترافي
  // ==========================================

  const style = document.createElement("style");

  style.textContent = `
    #quran-status {
      direction:rtl;
      text-align:center;
      padding:13px;
      margin:14px 0;
      color:#e8c477;
      background:linear-gradient(135deg,#102f32,#081b20);
      border:1px solid rgba(229,184,92,.4);
      border-radius:15px;
      line-height:1.9;
      font-size:14px;
    }

    #quran-audio {
      display:block;
      width:100%;
      margin:16px auto;
      accent-color:#d8ad55;
    }

    #quran-text {
      direction:rtl;
      text-align:justify;
      line-height:2.5;
      font-size:23px;
      padding:18px;
      margin:16px 0;
      color:#f4ead1;
      background:linear-gradient(145deg,#102e30,#091b20);
      border:1px solid rgba(229,184,92,.3);
      border-radius:18px;
    }

    .yaqeen-quran-toolbar {
      display:flex;
      flex-wrap:wrap;
      justify-content:center;
      gap:10px;
      margin:16px 0;
    }

    .yaqeen-surah-card {
      direction:rtl;
      padding:17px;
      margin:13px 0;
      border:1px solid rgba(229,184,92,.35);
      border-radius:19px;
      background:linear-gradient(145deg,#123b38,#0a2429);
      box-shadow:0 5px 16px rgba(0,0,0,.2);
    }

    .yaqeen-surah-title {
      color:#e8c477;
      font-size:19px;
      font-weight:700;
      margin:2px 0 16px;
      text-align:right;
    }

    .yaqeen-surah-actions {
      display:grid;
      grid-template-columns:repeat(2,minmax(0,1fr));
      gap:10px;
    }

    .yaqeen-quran-btn {
      display:flex;
      align-items:center;
      justify-content:center;
      gap:7px;
      width:100%;
      min-height:47px;
      padding:11px 9px;
      border-radius:13px;
      border:1px solid rgba(229,184,92,.55);
      color:#f4dfaa;
      background:linear-gradient(145deg,#174b42,#0b292d);
      font-family:inherit;
      font-size:14px;
      font-weight:700;
      cursor:pointer;
      transition:transform .18s ease,filter .18s ease;
    }

    .yaqeen-quran-btn:active {
      transform:scale(.97);
      filter:brightness(1.2);
    }

    .yaqeen-quran-btn:disabled {
      opacity:.55;
      cursor:not-allowed;
    }

    .yaqeen-listen-btn {
      color:#10251e;
      background:linear-gradient(135deg,#e9c777,#c99b43);
      border:1px solid #f4d995;
      box-shadow:0 3px 10px rgba(201,155,67,.2);
    }

    .yaqeen-read-btn {
      color:#e8f4e9;
      background:linear-gradient(135deg,#176052,#103c38);
      border:1px solid rgba(91,190,157,.6);
    }

    .yaqeen-download-btn {
      grid-column:1 / -1;
      color:#e7d5a5;
      background:linear-gradient(135deg,#263d3b,#142b2e);
      border:1px solid rgba(229,184,92,.35);
    }

    .yaqeen-quran-info {
      direction:rtl;
      text-align:center;
      color:#e5c477;
      padding:11px;
      line-height:1.9;
      font-size:13px;
    }

    .yaqeen-source-note {
      direction:rtl;
      text-align:center;
      color:#b9c9c3;
      font-size:12px;
      line-height:1.9;
      margin-top:18px;
      border-top:1px solid rgba(229,184,92,.2);
      padding-top:12px;
    }

    .yaqeen-ayah {
      cursor:pointer;
      border-radius:5px;
    }

    .yaqeen-ayah:active {
      background:rgba(229,184,92,.15);
    }

    .yaqeen-player-title {
      direction:rtl;
      text-align:center;
      color:#e8c477;
      font-size:15px;
      padding:10px;
      margin-top:12px;
    }

    @media(max-width:360px) {
      .yaqeen-surah-title {font-size:17px;}
      .yaqeen-quran-btn {font-size:12px;padding:10px 5px;}
    }
  `;

  document.head.appendChild(style);

  // ==========================================
  // التخزين المحلي
  // ==========================================

  let dbPromise = null;
  let reciters = [];
  let currentAudioUrl = null;
  let currentSession = 0;
  let currentSurahName = "";
  let currentPlayingNumber = null;
  let activeListenButton = null;

  function setStatus(message) {
    status.textContent = message;
  }

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670]/g, "")
      .replace(/\u0640/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/[^a-z0-9\u0600-\u06FF]/g, "");
  }

  function selectedReaderKey() {
    const value = readerSelect.value;

    if (readers[value]) return value;

    const option = readerSelect.options[readerSelect.selectedIndex];
    const label = normalize(option ? option.textContent : value);

    for (const key of Object.keys(readers)) {
      if (readers[key].some(name => normalize(name) === label)) {
        return key;
      }
    }

    return value || "unknown";
  }

  function isMossad() {
    return selectedReaderKey() === "abdulrahman_mossad";
  }

  function openDB() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("التخزين المحلي غير مدعوم"));
        return;
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;

        if (!db.objectStoreNames.contains(TEXT_STORE)) {
          db.createObjectStore(TEXT_STORE, { keyPath: "id" });
        }

        if (!db.objectStoreNames.contains(AUDIO_STORE)) {
          db.createObjectStore(AUDIO_STORE, { keyPath: "id" });
        }

        if (!db.objectStoreNames.contains(META_STORE)) {
          db.createObjectStore(META_STORE, { keyPath: "id" });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });

    return dbPromise;
  }

  async function dbGet(store, id) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
      const request = db.transaction(store, "readonly")
        .objectStore(store).get(id);

      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  }

  async function dbPut(store, value) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(value);

      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async function dbAll(store) {
    const db = await openDB();

    return new Promise((resolve, reject) => {
      const request = db.transaction(store, "readonly")
        .objectStore(store).getAll();

      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  }

  function textId(number) {
    return "surah:" + number;
  }

  function audioId(key, number) {
    return key + ":" + String(number).padStart(3, "0");
  }

  function stopAudio() {
    currentSession++;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();

    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl);
      currentAudioUrl = null;
    }

    currentPlayingNumber = null;

    if (activeListenButton) {
      activeListenButton.textContent = "▶ استماع";
      activeListenButton = null;
    }
  }

  function createButton(label, callback, className) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "yaqeen-quran-btn " + (className || "");
    button.textContent = label;
    button.addEventListener("click", callback);
    return button;
  }

  // ==========================================
  // القراء
  // ==========================================

  async function loadReciters() {
    try {
      const cached = await dbGet(META_STORE, "reciters");

      if (cached && Array.isArray(cached.value)) {
        reciters = cached.value;
      }
    } catch (error) {
      console.warn("تعذر قراءة القراء المحفوظين", error);
    }

    if (!navigator.onLine) return reciters.length > 0;

    try {
      const response = await fetch(API + "/reciters?language=ar");

      if (!response.ok) throw new Error("تعذر تحميل القراء");

      const result = await response.json();

      if (Array.isArray(result.reciters) && result.reciters.length) {
        reciters = result.reciters;

        await dbPut(META_STORE, {
          id: "reciters",
          value: reciters
        });
      }
    } catch (error) {
      console.warn(error);
    }

    return reciters.length > 0;
  }

  function findReader() {
    const aliases = readers[selectedReaderKey()] || [];

    return reciters.find(reciter => {
      const name = normalize(reciter.name);

      return aliases.some(alias => {
        const candidate = normalize(alias);

        return name === candidate ||
          (candidate.length >= 6 && name.includes(candidate)) ||
          (name.length >= 6 && candidate.includes(name));
      });
    }) || null;
  }

  function getAvailableSurahs(moshaf) {
    return String(moshaf.surah_list || "")
      .split(",")
      .map(Number)
      .filter(number => number >= 1 && number <= 114);
  }

  async function getAudioUrl(number) {
    if (isMossad()) {
      if (!mossadSurahs[number]) {
        throw new Error("هذه السورة غير متاحة لهذا القارئ");
      }

      return mossadSurahs[number];
    }

    if (!reciters.length) await loadReciters();

    const reciter = findReader();

    if (!reciter) {
      throw new Error("لم يتم العثور على القارئ. اتصل بالإنترنت وحاول مجدداً.");
    }

    const moshaf = (reciter.moshaf || []).find(item =>
      getAvailableSurahs(item).includes(Number(number))
    );

    if (!moshaf || !moshaf.server) {
      throw new Error("السورة غير متاحة لهذا القارئ");
    }

    const server = moshaf.server.endsWith("/")
      ? moshaf.server
      : moshaf.server + "/";

    return server + String(number).padStart(3, "0") + ".mp3";
  }

  // ==========================================
  // نص القرآن
  // ==========================================

  async function fetchSurahText(number) {
    const response = await fetch(TEXT_API + "/" + number + ".json");

    if (!response.ok) {
      throw new Error("تعذر تنزيل سورة " + surahNames[number - 1]);
    }

    const data = await response.json();

    if (!data || !Array.isArray(data.verses) || !data.verses.length) {
      throw new Error("نص السورة غير مكتمل");
    }

    return {
      id: textId(number),
      number,
      verses: data.verses,
      notice: "النص العثماني"
    };
  }

  async function getSurahText(number) {
    const cached = await dbGet(TEXT_STORE, textId(number));

    if (cached && Array.isArray(cached.verses) && cached.verses.length) {
      return cached;
    }

    if (!navigator.onLine) {
      throw new Error("السورة غير محفوظة. اتصل بالإنترنت ونزّل النص أولاً.");
    }

    const record = await fetchSurahText(number);
    await dbPut(TEXT_STORE, record);

    return record;
  }

  async function saveLastPosition(surah, ayah) {
    await dbPut(META_STORE, {
      id: "last-position",
      surah,
      ayah,
      updatedAt: Date.now()
    });
  }

  function addSourceNotice(data) {
    const notice = document.createElement("div");
    notice.className = "yaqeen-source-note";
    notice.textContent =
      "النص العثماني للقرآن الكريم — النص المحفوظ متاح للقراءة دون إنترنت.";
    reader.appendChild(notice);
  }

  async function downloadAllTexts() {
    if (!navigator.onLine) {
      setStatus("اتصل بالإنترنت لتنزيل نص القرآن أول مرة");
      return;
    }

    const button = document.getElementById("quran-download-texts");

    if (button) button.disabled = true;

    try {
      const existing = await dbAll(TEXT_STORE);
      const existingIds = new Set(existing.map(item => item && item.id));

      let count = 0;

      for (let number = 1; number <= 114; number++) {
        if (!existingIds.has(textId(number))) {
          const record = await fetchSurahText(number);
          await dbPut(TEXT_STORE, record);
        }

        count++;
        setStatus("جاري حفظ القرآن: " + count + " من 114 سورة");
      }

      setStatus("تم حفظ نص القرآن كاملاً: 114 سورة");
      await renderSurahs();

    } catch (error) {
      setStatus(
        (error.message || "تعذر التنزيل") +
        " — أعد المحاولة لاستكمال التنزيل"
      );
    } finally {
      if (button) button.disabled = false;
    }
  }

  // ==========================================
  // تنزيل الصوت والتحقق من الحفظ
  // ==========================================

  async function downloadSurahAudio(number) {
    if (!navigator.onLine) {
      throw new Error("اتصل بالإنترنت لتنزيل الصوت أولاً");
    }

    const key = selectedReaderKey();
    const id = audioId(key, number);

    const saved = await dbGet(AUDIO_STORE, id);

    if (saved && saved.blob && saved.blob.size > 0) {
      setStatus("التلاوة محفوظة بالفعل لهذا القارئ");
      return;
    }

    const url = await getAudioUrl(number);

    setStatus("جاري تنزيل سورة " + surahNames[number - 1]);

    let response;

    try {
      response = await fetch(url);
    } catch (error) {
      throw new Error(
        "تعذر تنزيل الصوت من الخادم. قد يمنع الخادم التنزيل داخل التطبيق."
      );
    }

    if (!response.ok) {
      throw new Error("تعذر تنزيل الصوت من الخادم");
    }

    const blob = await response.blob();

    if (!blob || !blob.size) {
      throw new Error("ملف الصوت فارغ ولم يتم حفظه");
    }

    await dbPut(AUDIO_STORE, {
      id,
      readerKey: key,
      surah: number,
      blob,
      size: blob.size,
      savedAt: Date.now()
    });

    const verify = await dbGet(AUDIO_STORE, id);

    if (!verify || !verify.blob || verify.blob.size !== blob.size) {
      throw new Error("لم يتم التأكد من حفظ ملف الصوت على الجهاز");
    }

    setStatus("تم تنزيل وحفظ التلاوة بنجاح على الجهاز");
    await renderSurahs();
  }

  // ==========================================
  // القراءة
  // ==========================================

  async function readSurah(number, verseToRestore) {
    stopAudio();

    const session = currentSession;
    currentSurahName = surahNames[number - 1];

    reader.innerHTML = "";

    setStatus("جاري تجهيز سورة " + currentSurahName);

    try {
      const data = await getSurahText(number);

      if (session !== currentSession) return;

      const heading = document.createElement("h2");
      heading.textContent = "سورة " + currentSurahName;

      heading.style.cssText =
        "text-align:center;color:#e5bd69;margin:5px 0 20px;font-size:25px;";

      reader.appendChild(heading);

      const container = document.createElement("div");

      container.style.cssText =
        "direction:rtl;text-align:justify;line-height:2.65;font-size:23px;";

      data.verses.forEach((ayah, index) => {
        const span = document.createElement("span");
        const ayahNumber = Number(ayah.id) || index + 1;

        span.id = "quran-ayah-" + number + "-" + (index + 1);
        span.className = "yaqeen-ayah";

        span.textContent =
          (ayah.text || "") + " ﴿" + ayahNumber + "﴾ ";

        span.title = "اضغط لحفظ موضع القراءة";

        span.addEventListener("click", async () => {
          try {
            await saveLastPosition(number, index + 1);

            setStatus(
              "تم حفظ موضع القراءة: " +
              currentSurahName + " - الآية " + (index + 1)
            );
          } catch (error) {
            setStatus("تعذر حفظ موضع القراءة");
          }
        });

        container.appendChild(span);
      });

      reader.appendChild(container);
      addSourceNotice(data);

      const ayahNumber = Math.max(
        1,
        Math.min(Number(verseToRestore) || 1, data.verses.length)
      );

      await saveLastPosition(number, ayahNumber);

      if (session !== currentSession) return;

      setStatus(
        "تم فتح سورة " + currentSurahName +
        (navigator.onLine ? "" : " — دون إنترنت")
      );

      const target = document.getElementById(
        "quran-ayah-" + number + "-" + ayahNumber
      );

      if (target) {
        target.scrollIntoView({
          behavior: "smooth",
          block: "center"
        });
      }

    } catch (error) {
      if (session !== currentSession) return;

      console.error("Quran text:", error);
      setStatus(error.message || "تعذر فتح السورة");
    }
  }

  async function resumeLastPosition() {
    try {
      const last = await dbGet(META_STORE, "last-position");

      if (!last || !last.surah) {
        setStatus("لا يوجد موضع قراءة محفوظ");
        return;
      }

      await readSurah(last.surah, last.ayah || 1);

    } catch (error) {
      setStatus("تعذر استعادة آخر موضع قراءة");
    }
  }

  // ==========================================
  // الاستماع - تشغيل وإيقاف مؤقت
  // ==========================================

  async function playSurah(number, button) {
    if (
      currentPlayingNumber === number &&
      audio.getAttribute("src")
    ) {
      if (audio.paused) {
        try {
          await audio.play();
          button.textContent = "Ⅱ إيقاف مؤقت";
          setStatus("استكمال الاستماع لسورة " + currentSurahName);
        } catch (error) {
          setStatus("تعذر استكمال تشغيل التلاوة");
        }
      } else {
        audio.pause();
        button.textContent = "▶ استكمال";
        setStatus("تم إيقاف التلاوة مؤقتاً");
      }

      return;
    }

    stopAudio();

    const session = currentSession;

    currentSurahName = surahNames[number - 1];
    currentPlayingNumber = number;
    activeListenButton = button;

    try {
      const key = selectedReaderKey();

      const saved = await dbGet(
        AUDIO_STORE,
        audioId(key, number)
      );

      if (session !== currentSession) return;

      if (saved && saved.blob && saved.blob.size > 0) {
        currentAudioUrl = URL.createObjectURL(saved.blob);
        audio.src = currentAudioUrl;

        setStatus("تشغيل التلاوة المحفوظة دون إنترنت");

      } else {
        if (!navigator.onLine) {
          throw new Error(
            "التلاوة غير محفوظة لهذا القارئ. نزّلها أولاً أثناء الاتصال."
          );
        }

        const url = await getAudioUrl(number);

        if (session !== currentSession) return;

        audio.src = url;
        setStatus("جاري تشغيل سورة " + currentSurahName);
      }

      audio.load();
      await audio.play();

      if (session !== currentSession) {
        audio.pause();
        return;
      }

      button.textContent = "Ⅱ إيقاف مؤقت";

    } catch (error) {
      if (session === currentSession) {
        currentPlayingNumber = null;
        activeListenButton = null;
        button.textContent = "▶ استماع";
        setStatus(error.message || "تعذر تشغيل التلاوة");
      }
    }
  }

  // ==========================================
  // عرض السور والأزرار
  // ==========================================

  async function renderSurahs() {
    surahList.innerHTML = "";

    const toolbar = document.createElement("div");
    toolbar.className = "yaqeen-quran-toolbar";

    const downloadTexts = createButton(
      "⬇ تنزيل نص القرآن كاملاً",
      downloadAllTexts
    );

    downloadTexts.id = "quran-download-texts";

    toolbar.appendChild(downloadTexts);

    toolbar.appendChild(
      createButton("↩ متابعة آخر قراءة", resumeLastPosition)
    );

    surahList.appendChild(toolbar);

    const key = selectedReaderKey();

    const [audioRecords, textRecords] = await Promise.all([
      dbAll(AUDIO_STORE),
      dbAll(TEXT_STORE)
    ]);

    const savedAudio = new Set(
      audioRecords
        .filter(item =>
          item &&
          item.readerKey === key &&
          item.blob &&
          item.blob.size > 0
        )
        .map(item => item.id)
    );

    const savedTexts = new Set(
      textRecords
        .filter(item =>
          item &&
          Array.isArray(item.verses) &&
          item.verses.length
        )
        .map(item => item.id)
    );

    const info = document.createElement("p");
    info.className = "yaqeen-quran-info";
    info.textContent =
      "النصوص المحفوظة: " + savedTexts.size + " / 114 سورة";

    surahList.appendChild(info);

    const available = isMossad()
      ? surahNames
          .map((name, index) => ({ number: index + 1, name }))
          .filter(item => mossadSurahs[item.number])
      : surahNames.map((name, index) => ({
          number: index + 1,
          name
        }));

    if (isMossad()) {
      const message = document.createElement("p");
      message.className = "yaqeen-quran-info";
      message.textContent =
        "التلاوات المتاحة لعبدالرحمن مسعد: 7 سور";
      surahList.appendChild(message);
    }

    available.forEach(surah => {
      const card = document.createElement("div");
      card.className = "yaqeen-surah-card";

      const heading = document.createElement("h3");
      heading.className = "yaqeen-surah-title";
      heading.textContent =
        surah.number + ". سورة " + surah.name;

      const actions = document.createElement("div");
      actions.className = "yaqeen-surah-actions";

      const readButton = createButton(
        "📖 قراءة السورة",
        () => readSurah(surah.number, 1),
        "yaqeen-read-btn"
      );

      const listenButton = createButton(
        "▶ استماع",
        () => playSurah(surah.number, listenButton),
        "yaqeen-listen-btn"
      );

      actions.appendChild(readButton);
      actions.appendChild(listenButton);

      const id = audioId(key, surah.number);
      const isSaved = savedAudio.has(id);

      const download = createButton(
        isSaved ? "✓ التلاوة محفوظة" : "⬇ تنزيل التلاوة",
        async () => {
          download.disabled = true;

          try {
            await downloadSurahAudio(surah.number);
          } catch (error) {
            setStatus(error.message || "تعذر تنزيل الصوت");
          } finally {
            download.disabled = false;
          }
        },
        "yaqeen-download-btn"
      );

      download.disabled = isSaved;

      actions.appendChild(download);

      card.appendChild(heading);
      card.appendChild(actions);

      surahList.appendChild(card);
    });
  }

  // ==========================================
  // أحداث مشغل الصوت
  // ==========================================

  audio.addEventListener("ended", () => {
    setStatus("انتهى الاستماع لسورة " + currentSurahName);

    if (activeListenButton) {
      activeListenButton.textContent = "▶ استماع";
    }

    currentPlayingNumber = null;
    activeListenButton = null;
  });

  audio.addEventListener("pause", () => {
    if (activeListenButton && currentPlayingNumber !== null) {
      activeListenButton.textContent = "▶ استكمال";
    }
  });

  audio.addEventListener("play", () => {
    if (activeListenButton) {
      activeListenButton.textContent = "Ⅱ إيقاف مؤقت";
    }
  });

  audio.addEventListener("error", () => {
    if (audio.getAttribute("src")) {
      setStatus("تعذر تشغيل الصوت. تحقق من الاتصال أو جرّب قارئاً آخر.");
    }
  });

  readerSelect.addEventListener("change", () => {
    stopAudio();
    reader.innerHTML = "";

    renderSurahs().catch(error => {
      setStatus(error.message || "تعذر تحديث قائمة السور");
    });
  });

  window.addEventListener("online", () => {
    setStatus("عاد الاتصال بالإنترنت");
  });

  window.addEventListener("offline", () => {
    setStatus("أنت الآن دون اتصال — المحتوى المحفوظ متاح");
  });

  window.addEventListener("beforeunload", () => {
    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl);
    }
  });

  // ==========================================
  // بدء التشغيل
  // ==========================================

  async function init() {
    try {
      setStatus("جاري تجهيز مكتبة القرآن الكريم...");

      await openDB();
      await loadReciters();
      await renderSurahs();

      setStatus(
        navigator.onLine
          ? "اختر سورة للقراءة أو الاستماع أو التنزيل"
          : "وضع عدم الاتصال: المحتوى المحفوظ متاح"
      );

    } catch (error) {
      console.error("Quran initialization:", error);

      setStatus(
        "تعذر تشغيل مكتبة القرآن: " +
        (error.message || "خطأ غير معروف")
      );
    }
  }

  init();

})();
