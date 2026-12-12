/* Sunday VR Poll — language selection (i18n).
   English is the source/reference language and the default. Choosing another
   language remembers it in localStorage (vrpoll.lang.v1, shared by every
   page, like the remembered voter name) and translates the page in place
   using i18n/<code>.json dictionaries keyed by the English string.
   Translations were produced with AI help and may not be perfectly
   accurate — a notice under the selector always says so: a warning in the
   active language when it isn't English, and in English when English is
   selected. The notice also says the VR session itself (voice chat in
   party/game) is in English only, whatever site language is chosen.
   No cookies; localStorage only. Voting/API behaviour is untouched. */
(function () {
  "use strict";
  var LANG_KEY = "vrpoll.lang.v1";
  var LANGUAGES = [
    ["en", "English"], ["fr", "Français"], ["es", "Español"], ["de", "Deutsch"],
    ["it", "Italiano"], ["pt", "Português"], ["nl", "Nederlands"], ["pl", "Polski"],
    ["uk", "Українська"], ["ru", "Русский"], ["ar", "العربية"], ["hi", "हिन्दी"],
    ["tr", "Türkçe"], ["zh", "中文（简体）"], ["ja", "日本語"], ["ko", "한국어"],
    ["sv", "Svenska"]
  ];
  var DISCLAIMER_EN = "Translations were produced with AI help and may not be perfectly accurate. English is the reference version.";
  var SESSION_EN = "The VR session itself is in English only.";
  var ENGLISH_ONLY_NOTE = SESSION_EN + " Other site languages are AI-assisted translations and may not be perfectly accurate.";
  var SESSION_NOTES = {
    fr: "La session VR elle-même se déroule uniquement en anglais.",
    es: "La sesión de VR en sí es solo en inglés.",
    de: "Die VR-Session selbst findet nur auf Englisch statt.",
    it: "La sessione VR stessa si svolge solo in inglese.",
    pt: "A sessão de VR em si é apenas em inglês.",
    nl: "De VR-sessie zelf is alleen in het Engels.",
    pl: "Sama sesja VR odbywa się wyłącznie po angielsku.",
    uk: "Сама VR-сесія проводиться лише англійською мовою.",
    ru: "Сама VR-сессия проходит только на английском языке.",
    ar: "جلسة الواقع الافتراضي نفسها باللغة الإنجليزية فقط.",
    hi: "VR सत्र स्वयं केवल अंग्रेज़ी में होता है।",
    tr: "VR oturumunun kendisi yalnızca İngilizce yapılır.",
    zh: "VR 活动本身仅使用英语。",
    ja: "VRセッション自体は英語のみで行われます。",
    ko: "VR 세션 자체는 영어로만 진행됩니다.",
    sv: "Själva VR-sessionen är endast på engelska."
  };
  var DISCLAIMERS = {
    fr: "Les traductions ont été réalisées avec l'aide d'une IA et peuvent ne pas être parfaitement exactes. La version anglaise fait foi.",
    es: "Las traducciones se han realizado con ayuda de IA y pueden no ser perfectamente exactas. La versión en inglés es la de referencia.",
    de: "Die Übersetzungen wurden mit Hilfe von KI erstellt und sind möglicherweise nicht ganz genau. Die englische Fassung ist maßgeblich.",
    it: "Le traduzioni sono state realizzate con l'aiuto dell'IA e potrebbero non essere perfettamente accurate. La versione inglese è quella di riferimento.",
    pt: "As traduções foram feitas com ajuda de IA e podem não estar perfeitamente corretas. A versão em inglês é a de referência.",
    nl: "De vertalingen zijn gemaakt met hulp van AI en zijn mogelijk niet helemaal nauwkeurig. De Engelse versie is leidend.",
    pl: "Tłumaczenia powstały przy pomocy AI i mogą nie być w pełni dokładne. Wersja angielska jest wersją odniesienia.",
    uk: "Переклади виконано за допомогою ШІ, тож вони можуть бути не зовсім точними. Англійська версія є еталонною.",
    ru: "Переводы выполнены с помощью ИИ и могут быть не совсем точными. Эталонной является английская версия.",
    ar: "تمت الترجمات بمساعدة الذكاء الاصطناعي وقد لا تكون دقيقة تمامًا. النسخة الإنجليزية هي المرجع.",
    hi: "अनुवाद AI की सहायता से किए गए हैं और पूरी तरह सटीक नहीं हो सकते। अंग्रेज़ी संस्करण ही संदर्भ है।",
    tr: "Çeviriler yapay zekâ yardımıyla yapılmıştır ve tam olarak doğru olmayabilir. İngilizce sürüm referanstır.",
    zh: "翻译由 AI 协助完成，可能不完全准确。以英文版为准。",
    ja: "翻訳はAIの支援で作成されており、完全に正確ではない場合があります。英語版が基準です。",
    ko: "번역은 AI의 도움을 받아 작성되었으며 완전히 정확하지 않을 수 있습니다. 영어 버전이 기준입니다.",
    sv: "Översättningarna har gjorts med hjälp av AI och kan vara ungefär korrekta. Den engelska versionen gäller."
  };

  var REQUEST_STRINGS = {
    en: ["Your language missing? Request it", "Language name", "Note / contact (optional)", "Send request", "Thanks — request sent!", "Could not send — try again."],
    fr: ["Votre langue manque ? Demandez-la", "Nom de la langue", "Note / contact (facultatif)", "Envoyer la demande", "Merci — demande envoyée !", "Envoi impossible — réessayez."],
    es: ["¿Falta tu idioma? Solicítalo", "Nombre del idioma", "Nota / contacto (opcional)", "Enviar solicitud", "¡Gracias! Solicitud enviada.", "No se pudo enviar; inténtalo de nuevo."],
    de: ["Deine Sprache fehlt? Fordere sie an", "Sprachname", "Notiz / Kontakt (optional)", "Anfrage senden", "Danke — Anfrage gesendet!", "Senden fehlgeschlagen — versuch es erneut."],
    it: ["Manca la tua lingua? Richiedila", "Nome della lingua", "Nota / contatto (facoltativo)", "Invia richiesta", "Grazie — richiesta inviata!", "Invio non riuscito — riprova."],
    pt: ["Falta o teu idioma? Pede-o", "Nome do idioma", "Nota / contacto (opcional)", "Enviar pedido", "Obrigado — pedido enviado!", "Não foi possível enviar — tenta outra vez."],
    nl: ["Ontbreekt jouw taal? Vraag hem aan", "Taalnaam", "Notitie / contact (optioneel)", "Verzoek versturen", "Bedankt — verzoek verstuurd!", "Versturen mislukt — probeer opnieuw."],
    pl: ["Brakuje Twojego języka? Zgłoś go", "Nazwa języka", "Uwaga / kontakt (opcjonalnie)", "Wyślij zgłoszenie", "Dziękujemy — zgłoszenie wysłane!", "Nie udało się wysłać — spróbuj ponownie."],
    uk: ["Немає вашої мови? Запросіть її", "Назва мови", "Примітка / контакт (необов'язково)", "Надіслати запит", "Дякуємо — запит надіслано!", "Не вдалося надіслати — спробуйте ще раз."],
    ru: ["Нет вашего языка? Запросите его", "Название языка", "Примечание / контакт (необязательно)", "Отправить запрос", "Спасибо — запрос отправлен!", "Не удалось отправить — попробуйте ещё раз."],
    ar: ["لغتك غير موجودة؟ اطلبها", "اسم اللغة", "ملاحظة / وسيلة تواصل (اختياري)", "إرسال الطلب", "شكرًا — تم إرسال الطلب!", "تعذّر الإرسال — حاول مرة أخرى."],
    hi: ["आपकी भाषा नहीं है? अनुरोध करें", "भाषा का नाम", "नोट / संपर्क (वैकल्पिक)", "अनुरोध भेजें", "धन्यवाद — अनुरोध भेजा गया!", "भेज नहीं सके — फिर कोशिश करें।"],
    tr: ["Diliniz yok mu? İsteyin", "Dil adı", "Not / iletişim (isteğe bağlı)", "İsteği gönder", "Teşekkürler — istek gönderildi!", "Gönderilemedi — tekrar deneyin."],
    zh: ["没有你的语言？申请添加", "语言名称", "备注 / 联系方式（可选）", "发送申请", "谢谢——申请已发送！", "发送失败——请重试。"],
    ja: ["あなたの言語がありませんか？リクエスト", "言語名", "メモ / 連絡先（任意）", "リクエストを送る", "ありがとうございます — 送信しました！", "送信できませんでした — もう一度お試しください。"],
    ko: ["원하는 언어가 없나요? 요청하세요", "언어 이름", "메모 / 연락처 (선택)", "요청 보내기", "감사합니다 — 요청이 전송되었습니다!", "전송 실패 — 다시 시도하세요."],
    sv: ["Saknas ditt språk? Be om det", "Språkets namn", "Anteckning / kontakt (valfritt)", "Skicka förfrågan", "Tack — förfrågan skickad!", "Kunde inte skicka — försök igen."]
  };

  var FEEDBACK_STRINGS = {
    en: ["Translation issue? Tell me", "Which text is wrong or unclear? Suggested fix?", "Send feedback", "Thanks — feedback sent!"],
    fr: ["Un problème de traduction ? Dites-le-moi", "Quel texte est incorrect ou peu clair ? Correction suggérée ?", "Envoyer", "Merci — retour envoyé !"],
    es: ["¿Problema de traducción? Cuéntame", "¿Qué texto está mal o no se entiende? ¿Corrección sugerida?", "Enviar", "¡Gracias! Comentario enviado."],
    de: ["Übersetzungsfehler? Sag mir Bescheid", "Welcher Text ist falsch oder unklar? Korrekturvorschlag?", "Senden", "Danke — Feedback gesendet!"],
    it: ["Problema di traduzione? Dimmelo", "Quale testo è sbagliato o poco chiaro? Correzione suggerita?", "Invia", "Grazie — segnalazione inviata!"],
    pt: ["Problema de tradução? Conta-me", "Que texto está errado ou pouco claro? Correção sugerida?", "Enviar", "Obrigado — comentário enviado!"],
    nl: ["Vertaalfout? Laat het me weten", "Welke tekst klopt niet of is onduidelijk? Suggestie?", "Versturen", "Bedankt — feedback verstuurd!"],
    pl: ["Problem z tłumaczeniem? Daj mi znać", "Który tekst jest błędny lub niejasny? Proponowana poprawka?", "Wyślij", "Dziękujemy — uwaga wysłana!"],
    uk: ["Проблема з перекладом? Повідомте мені", "Який текст неправильний або незрозумілий? Запропоноване виправлення?", "Надіслати", "Дякуємо — відгук надіслано!"],
    ru: ["Проблема с переводом? Сообщите мне", "Какой текст неверен или непонятен? Предложенное исправление?", "Отправить", "Спасибо — отзыв отправлен!"],
    ar: ["مشكلة في الترجمة؟ أخبرني", "ما النص الخاطئ أو غير الواضح؟ ما التصحيح المقترح؟", "إرسال", "شكرًا — تم إرسال الملاحظة!"],
    hi: ["अनुवाद में समस्या? मुझे बताएं", "कौन-सा पाठ गलत या अस्पष्ट है? सुझाया सुधार?", "भेजें", "धन्यवाद — प्रतिक्रिया भेजी गई!"],
    tr: ["Çeviri sorunu mu var? Bana söyleyin", "Hangi metin yanlış veya belirsiz? Önerilen düzeltme?", "Gönder", "Teşekkürler — geri bildirim gönderildi!"],
    zh: ["翻译有问题？告诉我", "哪段文字有误或不清楚？建议如何修改？", "发送反馈", "谢谢——反馈已发送！"],
    ja: ["翻訳の問題？お知らせください", "どのテキストが間違い／分かりにくいですか？修正案は？", "送信", "ありがとうございます — 送信しました！"],
    ko: ["번역 문제? 알려주세요", "어떤 텍스트가 틀렸거나 불명확한가요? 제안하는 수정은?", "보내기", "감사합니다 — 피드백이 전송되었습니다!"],
    sv: ["Översättningsfel? Berätta för mig", "Vilken text är fel eller otydlig? Förslag på rättelse?", "Skicka", "Tack — feedback skickad!"]
  };
  var lang = "en";
  try {
    var saved = localStorage.getItem(LANG_KEY);
    if (saved && LANGUAGES.some(function (l) { return l[0] === saved; })) lang = saved;
  } catch (e) {}
  var dict = null;          // English -> translation for current language
  var phraseKeys = [];      // keys usable for in-sentence replacement, longest first
  var originals = new WeakMap(); // text node / element -> {orig, last}
  var applying = false;

  function localeTag() { return lang === "zh" ? "zh-CN" : lang; }

  function addCalendarNames(d) {
    // Weekday/month names via Intl so dates like "Sunday 14 December" localise.
    try {
      var loc = localeTag();
      var wd = new Intl.DateTimeFormat(loc, { weekday: "long", timeZone: "UTC" });
      var mo = new Intl.DateTimeFormat(loc, { month: "long", timeZone: "UTC" });
      var enWd = new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "UTC" });
      var enMo = new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" });
      for (var i = 0; i < 7; i++) {
        var dt = new Date(Date.UTC(2024, 0, 7 + i)); // a Sunday
        d[enWd.format(dt)] = wd.format(dt);
      }
      for (var m = 0; m < 12; m++) {
        var dm = new Date(Date.UTC(2024, m, 15));
        d[enMo.format(dm)] = mo.format(dm);
      }
    } catch (e) {}
  }

  function translateString(s) {
    if (!dict || !s) return s;
    var norm = s.replace(/\s+/g, " ").trim();
    if (!norm) return s;
    if (Object.prototype.hasOwnProperty.call(dict, norm)) {
      // Preserve surrounding whitespace of the original node.
      var lead = /^\s*/.exec(s)[0], trail = /\s*$/.exec(s)[0];
      return lead + dict[norm] + trail;
    }
    // In-sentence fragments (dynamic strings built by concatenation).
    var out = s, changed = false;
    for (var i = 0; i < phraseKeys.length; i++) {
      var k = phraseKeys[i];
      if (out.indexOf(k) !== -1) {
        out = out.split(k).join(dict[k]);
        changed = true;
      }
    }
    return changed ? out : s;
  }

  function processTextNode(node) {
    var rec = originals.get(node);
    if (!rec || (node.nodeValue !== rec.last && node.nodeValue !== rec.orig)) {
      rec = { orig: node.nodeValue, last: node.nodeValue };
      originals.set(node, rec);
    }
    var next = lang === "en" ? rec.orig : translateString(rec.orig);
    if (node.nodeValue !== next) node.nodeValue = next;
    rec.last = next;
  }

  var ATTRS = ["placeholder", "title", "aria-label", "alt"];
  function processElement(el) {
    ATTRS.forEach(function (a) {
      if (!el.hasAttribute || !el.hasAttribute(a)) return;
      var key = "attr:" + a;
      var store = originals.get(el) || {};
      var cur = el.getAttribute(a);
      if (!store[key] || (cur !== store[key].last && cur !== store[key].orig)) {
        store[key] = { orig: cur, last: cur };
      }
      var next = lang === "en" ? store[key].orig : translateString(store[key].orig);
      if (cur !== next) el.setAttribute(a, next);
      store[key].last = next;
      originals.set(el, store);
    });
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { processTextNode(root); return; }
    if (root.nodeType !== 1) return;
    if (root.id === "lang-picker" || root.closest && root.closest("#lang-picker")) return;
    if (/^(SCRIPT|STYLE|TEXTAREA)$/.test(root.tagName)) return;
    processElement(root);
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: function (n) {
        if (n.nodeType === 1) {
          if (/^(SCRIPT|STYLE|TEXTAREA)$/.test(n.tagName)) return NodeFilter.FILTER_REJECT;
          if (n.id === "lang-picker") return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = walker.nextNode())) {
      if (n.nodeType === 3) processTextNode(n); else processElement(n);
    }
  }

  function applyAll() {
    applying = true;
    try {
      walk(document.body);
      if (document.title) {
        var t = lang === "en" ? document.title : translateString(document.title);
        if (t !== document.title) document.title = t;
      }
    } finally { applying = false; }
  }

  function buildPicker() {
    var wrap = document.createElement("div");
    wrap.id = "lang-picker";
    wrap.style.cssText = "display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin:.75rem 0 0;font-size:.9rem";
    var label = document.createElement("label");
    label.htmlFor = "lang-select";
    label.textContent = "🌐 Language";
    var sel = document.createElement("select");
    sel.id = "lang-select";
    sel.setAttribute("aria-label", "Language");
    sel.style.cssText = "font:inherit;padding:.35rem .5rem;border-radius:.5rem";
    LANGUAGES.forEach(function (l) {
      var o = document.createElement("option");
      o.value = l[0]; o.textContent = l[1];
      if (l[0] === lang) o.selected = true;
      sel.appendChild(o);
    });
    var note = document.createElement("p");
    note.id = "lang-note";
    note.style.cssText = "flex-basis:100%;margin:0;opacity:.75;font-size:.82rem";
    wrap.appendChild(label); wrap.appendChild(sel); wrap.appendChild(note);
    var nav = document.getElementById("site-nav");
    if (nav && nav.parentNode) nav.parentNode.insertBefore(wrap, nav.nextSibling);
    else if (document.body.firstChild) document.body.insertBefore(wrap, document.body.firstChild);
    sel.addEventListener("change", function () { setLanguage(sel.value); });
    var rs = REQUEST_STRINGS[lang] || REQUEST_STRINGS.en;
    var toggle = document.createElement("button");
    toggle.type = "button"; toggle.id = "lang-request-toggle";
    toggle.textContent = rs[0];
    toggle.style.cssText = "font:inherit;background:none;border:none;color:inherit;text-decoration:underline;cursor:pointer;padding:.35rem 0";
    var form = document.createElement("form");
    form.id = "lang-request-form";
    form.style.cssText = "display:none;flex-basis:100%;gap:.5rem;flex-wrap:wrap;align-items:center";
    var langInput = document.createElement("input");
    langInput.required = true; langInput.maxLength = 60; langInput.placeholder = rs[1];
    langInput.style.cssText = "font:inherit;padding:.4rem .5rem;border-radius:.5rem";
    var noteInput = document.createElement("input");
    noteInput.maxLength = 500; noteInput.placeholder = rs[2];
    noteInput.style.cssText = langInput.style.cssText;
    var honey = document.createElement("input");
    honey.type = "text"; honey.name = "website"; honey.tabIndex = -1;
    honey.autocomplete = "off"; honey.style.display = "none";
    var send = document.createElement("button");
    send.type = "submit"; send.textContent = rs[3];
    send.style.cssText = "font:inherit;padding:.4rem .8rem;border-radius:.5rem;cursor:pointer";
    var status = document.createElement("span");
    status.id = "lang-request-status"; status.setAttribute("role", "status");
    form.appendChild(langInput); form.appendChild(noteInput);
    form.appendChild(honey); form.appendChild(send); form.appendChild(status);
    toggle.addEventListener("click", function () {
      form.style.display = form.style.display === "none" ? "flex" : "none";
      if (form.style.display === "flex") langInput.focus();
    });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var cur = REQUEST_STRINGS[lang] || REQUEST_STRINGS.en;
      send.disabled = true;
      fetch("/api/language-request", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: langInput.value, note: noteInput.value, website: honey.value })
      }).then(function (r) {
        status.textContent = r.ok ? cur[4] : cur[5];
        if (r.ok) { langInput.value = ""; noteInput.value = ""; }
      }).catch(function () { status.textContent = cur[5]; })
        .finally(function () { send.disabled = false; });
    });
    wrap.appendChild(toggle); wrap.appendChild(form);
    var fs = FEEDBACK_STRINGS[lang] || FEEDBACK_STRINGS.en;
    var fbToggle = document.createElement("button");
    fbToggle.type = "button"; fbToggle.id = "lang-feedback-toggle";
    fbToggle.textContent = fs[0]; fbToggle.style.cssText = toggle.style.cssText;
    var fbForm = document.createElement("form");
    fbForm.id = "lang-feedback-form"; fbForm.style.cssText = form.style.cssText;
    var fbLang = document.createElement("input");
    fbLang.required = true; fbLang.maxLength = 60; fbLang.style.cssText = langInput.style.cssText;
    fbLang.value = (LANGUAGES.filter(function (l) { return l[0] === lang; })[0] || [])[1] || lang;
    var fbText = document.createElement("input");
    fbText.required = true; fbText.maxLength = 1000; fbText.placeholder = fs[1];
    fbText.style.cssText = langInput.style.cssText; fbText.style.flex = "1 1 260px";
    var fbContact = document.createElement("input");
    fbContact.maxLength = 120; fbContact.placeholder = rs[2];
    fbContact.style.cssText = langInput.style.cssText;
    var fbHoney = document.createElement("input");
    fbHoney.type = "text"; fbHoney.name = "website"; fbHoney.tabIndex = -1;
    fbHoney.autocomplete = "off"; fbHoney.style.display = "none";
    var fbSend = document.createElement("button");
    fbSend.type = "submit"; fbSend.textContent = fs[2]; fbSend.style.cssText = send.style.cssText;
    var fbStatus = document.createElement("span");
    fbStatus.setAttribute("role", "status");
    fbForm.appendChild(fbLang); fbForm.appendChild(fbText); fbForm.appendChild(fbContact);
    fbForm.appendChild(fbHoney); fbForm.appendChild(fbSend); fbForm.appendChild(fbStatus);
    fbToggle.addEventListener("click", function () {
      fbForm.style.display = fbForm.style.display === "none" ? "flex" : "none";
      if (fbForm.style.display === "flex") {
        fbLang.value = (LANGUAGES.filter(function (l) { return l[0] === lang; })[0] || [])[1] || lang;
        fbText.focus();
      }
    });
    fbForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var curF = FEEDBACK_STRINGS[lang] || FEEDBACK_STRINGS.en;
      var curR = REQUEST_STRINGS[lang] || REQUEST_STRINGS.en;
      fbSend.disabled = true;
      fetch("/api/language-request", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "feedback", language: fbLang.value, note: fbText.value,
          contact: fbContact.value, page: location.pathname, website: fbHoney.value })
      }).then(function (r) {
        fbStatus.textContent = r.ok ? curF[3] : curR[5];
        if (r.ok) fbText.value = "";
      }).catch(function () { fbStatus.textContent = curR[5]; })
        .finally(function () { fbSend.disabled = false; });
    });
    wrap.appendChild(fbToggle); wrap.appendChild(fbForm);


    updateNote();
  }

  function updateNote() {
    var note = document.getElementById("lang-note");
    if (!note) return;
    note.textContent = lang === "en" ? ENGLISH_ONLY_NOTE :
      (DISCLAIMERS[lang] || "") + " " + (SESSION_NOTES[lang] || SESSION_EN) +
      " " + DISCLAIMER_EN + " " + SESSION_EN;
    note.style.display = "";
    var rs = REQUEST_STRINGS[lang] || REQUEST_STRINGS.en;
    var t = document.getElementById("lang-request-toggle");
    if (t) t.textContent = rs[0];
    var f = document.getElementById("lang-request-form");
    if (f) {
      var inputs = f.querySelectorAll("input");
      if (inputs[0]) inputs[0].placeholder = rs[1];
      if (inputs[1]) inputs[1].placeholder = rs[2];
      var btn = f.querySelector("button[type=submit]");
      if (btn) btn.textContent = rs[3];
    }
    var fs2 = FEEDBACK_STRINGS[lang] || FEEDBACK_STRINGS.en;
    var ft = document.getElementById("lang-feedback-toggle");
    if (ft) ft.textContent = fs2[0];
    var ff = document.getElementById("lang-feedback-form");
    if (ff) {
      var fi = ff.querySelectorAll("input");
      if (fi[1]) fi[1].placeholder = fs2[1];
      if (fi[2]) fi[2].placeholder = rs[2];
      var fb2 = ff.querySelector("button[type=submit]");
      if (fb2) fb2.textContent = fs2[2];
    }
  }

  function setLanguage(code) {
    lang = code;
    try { localStorage.setItem(LANG_KEY, code); } catch (e) {}
    document.documentElement.lang = localeTag();
    document.documentElement.dir = code === "ar" ? "rtl" : "ltr";
    updateNote();
    if (code === "en") { dict = null; phraseKeys = []; applyAll(); return; }
    fetch("i18n/" + code + ".json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (d) {
        if (lang !== code) return;
        dict = d || {};
        addCalendarNames(dict);
        phraseKeys = Object.keys(dict)
          .filter(function (k) { return k.length >= 8; })
          .sort(function (a, b) { return b.length - a.length; });
        applyAll();
      })
      .catch(function () { /* stay in English if the dictionary fails */ });
  }

  // Translate native dialogs too (e.g. admin delete confirmation).
  ["confirm", "alert"].forEach(function (fn) {
    var orig = window[fn];
    if (typeof orig !== "function") return;
    window[fn] = function (msg) {
      return orig.call(window, lang === "en" ? msg : translateString(String(msg)));
    };
  });

  function init() {
    buildPicker();
    document.documentElement.lang = localeTag();
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    if (lang !== "en") setLanguage(lang);
    var obs = new MutationObserver(function (muts) {
      if (applying || lang === "en") return;
      applying = true;
      try {
        muts.forEach(function (m) {
          if (m.type === "characterData") processTextNode(m.target);
          m.addedNodes && m.addedNodes.forEach(function (n) { walk(n); });
        });
      } finally { applying = false; }
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
  window.VRPollI18n = { setLanguage: setLanguage, getLanguage: function () { return lang; } };
})();
