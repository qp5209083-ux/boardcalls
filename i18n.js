const KEYS = [
  "nav.home", "nav.play", "nav.friends", "nav.practice", "nav.profile", "nav.settings", "nav.notifications", "nav.chat",
  "auth.signup", "auth.login", "auth.email", "auth.password", "auth.gender", "auth.male", "auth.female", "auth.createAccount",
  "settings.appearance", "settings.language", "settings.gameplay", "theme.system", "theme.light", "theme.dark", "theme.midnight",
  "animation.label", "animation.off", "animation.fast", "animation.smooth",
  "call.micOn", "call.micMuted", "call.cameraOn", "call.cameraOff", "call.deafen", "call.deafened", "call.leave",
  "game.offerDraw", "game.resign", "game.moves", "game.review", "common.logout", "common.more"
];

const rows = {
  en: ["Home","Play","Friends","Practice","Profile","Settings","Notifications","Chat","Sign up","Log in","Email address","Password","Gender","Male","Female","Create account","Appearance","Language","Gameplay","System","Light","Dark","Midnight","Piece Animation","Off","Fast","Smooth","Mic On","Mic Muted","Camera On","Camera Off","Deafen","Deafened","Leave Call","Offer draw","Resign","Moves","Review Game","Log out","More"],
  ar: ["الرئيسية","العب","الأصدقاء","التدريب","الملف الشخصي","الإعدادات","الإشعارات","الدردشة","إنشاء حساب","تسجيل الدخول","البريد الإلكتروني","كلمة المرور","الجنس","ذكر","أنثى","إنشاء حساب","المظهر","اللغة","أسلوب اللعب","النظام","فاتح","داكن","منتصف الليل","حركة القطع","إيقاف","سريعة","سلسة","الميكروفون يعمل","الميكروفون مكتوم","الكاميرا تعمل","الكاميرا متوقفة","كتم الكل","تم كتم الكل","مغادرة المكالمة","عرض التعادل","استسلام","النقلات","مراجعة المباراة","تسجيل الخروج","المزيد"],
  fr: ["Accueil","Jouer","Amis","Entraînement","Profil","Paramètres","Notifications","Discussion","S’inscrire","Se connecter","Adresse e-mail","Mot de passe","Genre","Homme","Femme","Créer un compte","Apparence","Langue","Jeu","Système","Clair","Sombre","Minuit","Animation des pièces","Désactivée","Rapide","Fluide","Micro activé","Micro coupé","Caméra activée","Caméra désactivée","Assourdir","Assourdi","Quitter l’appel","Proposer nulle","Abandonner","Coups","Analyser la partie","Se déconnecter","Plus"],
  es: ["Inicio","Jugar","Amigos","Práctica","Perfil","Ajustes","Notificaciones","Chat","Registrarse","Iniciar sesión","Correo electrónico","Contraseña","Género","Masculino","Femenino","Crear cuenta","Apariencia","Idioma","Juego","Sistema","Claro","Oscuro","Medianoche","Animación de piezas","Desactivada","Rápida","Suave","Micrófono activo","Micrófono silenciado","Cámara activa","Cámara apagada","Ensordecer","Ensordecido","Salir de la llamada","Ofrecer tablas","Rendirse","Movimientos","Revisar partida","Cerrar sesión","Más"],
  de: ["Start","Spielen","Freunde","Training","Profil","Einstellungen","Benachrichtigungen","Chat","Registrieren","Anmelden","E-Mail-Adresse","Passwort","Geschlecht","Männlich","Weiblich","Konto erstellen","Darstellung","Sprache","Spiel","System","Hell","Dunkel","Mitternacht","Figurenanimation","Aus","Schnell","Sanft","Mikrofon an","Mikrofon stumm","Kamera an","Kamera aus","Stummschalten","Stummgeschaltet","Anruf verlassen","Remis anbieten","Aufgeben","Züge","Partieanalyse","Abmelden","Mehr"],
  pt: ["Início","Jogar","Amigos","Prática","Perfil","Definições","Notificações","Chat","Criar conta","Entrar","Endereço de e-mail","Palavra-passe","Género","Masculino","Feminino","Criar conta","Aparência","Idioma","Jogabilidade","Sistema","Claro","Escuro","Meia-noite","Animação das peças","Desligada","Rápida","Suave","Microfone ligado","Microfone silenciado","Câmara ligada","Câmara desligada","Ensurdecer","Ensurdecido","Sair da chamada","Oferecer empate","Desistir","Jogadas","Rever partida","Sair","Mais"],
  it: ["Home","Gioca","Amici","Allenamento","Profilo","Impostazioni","Notifiche","Chat","Registrati","Accedi","Indirizzo email","Password","Genere","Maschio","Femmina","Crea account","Aspetto","Lingua","Gioco","Sistema","Chiaro","Scuro","Mezzanotte","Animazione pezzi","Disattivata","Veloce","Fluida","Microfono attivo","Microfono disattivato","Camera attiva","Camera disattivata","Disattiva audio","Audio disattivato","Lascia chiamata","Offri patta","Abbandona","Mosse","Analizza partita","Esci","Altro"],
  nl: ["Start","Spelen","Vrienden","Oefenen","Profiel","Instellingen","Meldingen","Chat","Registreren","Inloggen","E-mailadres","Wachtwoord","Geslacht","Man","Vrouw","Account maken","Weergave","Taal","Spel","Systeem","Licht","Donker","Middernacht","Stukanimatie","Uit","Snel","Vloeiend","Microfoon aan","Microfoon gedempt","Camera aan","Camera uit","Alles dempen","Alles gedempt","Gesprek verlaten","Remise aanbieden","Opgeven","Zetten","Partij bekijken","Uitloggen","Meer"],
  tr: ["Ana Sayfa","Oyna","Arkadaşlar","Pratik","Profil","Ayarlar","Bildirimler","Sohbet","Kaydol","Giriş yap","E-posta adresi","Şifre","Cinsiyet","Erkek","Kadın","Hesap oluştur","Görünüm","Dil","Oynanış","Sistem","Açık","Koyu","Gece Yarısı","Taş Animasyonu","Kapalı","Hızlı","Akıcı","Mikrofon açık","Mikrofon sessiz","Kamera açık","Kamera kapalı","Sesi kes","Ses kesildi","Aramadan ayrıl","Beraberlik teklif et","Pes et","Hamleler","Oyunu incele","Çıkış yap","Daha fazla"],
  ru: ["Главная","Играть","Друзья","Практика","Профиль","Настройки","Уведомления","Чат","Регистрация","Войти","Электронная почта","Пароль","Пол","Мужской","Женский","Создать аккаунт","Оформление","Язык","Игра","Системная","Светлая","Тёмная","Полночь","Анимация фигур","Выкл.","Быстрая","Плавная","Микрофон включён","Микрофон выключен","Камера включена","Камера выключена","Заглушить","Заглушено","Покинуть звонок","Предложить ничью","Сдаться","Ходы","Анализ партии","Выйти","Ещё"],
  "zh-CN": ["主页","对弈","好友","练习","个人资料","设置","通知","聊天","注册","登录","电子邮箱","密码","性别","男","女","创建账户","外观","语言","游戏","跟随系统","浅色","深色","午夜","棋子动画","关闭","快速","平滑","麦克风开启","麦克风静音","摄像头开启","摄像头关闭","静音双方","已静音双方","离开通话","提议和棋","认输","着法","复盘","退出登录","更多"],
  hi: ["होम","खेलें","मित्र","अभ्यास","प्रोफ़ाइल","सेटिंग्स","सूचनाएँ","चैट","साइन अप","लॉग इन","ईमेल पता","पासवर्ड","लिंग","पुरुष","महिला","खाता बनाएँ","दिखावट","भाषा","गेमप्ले","सिस्टम","लाइट","डार्क","मिडनाइट","मोहरों का एनीमेशन","बंद","तेज़","स्मूद","माइक चालू","माइक म्यूट","कैमरा चालू","कैमरा बंद","आवाज़ बंद","आवाज़ बंद है","कॉल छोड़ें","ड्रॉ की पेशकश","हार मानें","चालें","गेम समीक्षा","लॉग आउट","अधिक"],
  ur: ["ہوم","کھیلیں","دوست","مشق","پروفائل","ترتیبات","اطلاعات","چیٹ","اکاؤنٹ بنائیں","لاگ ان","ای میل پتہ","پاس ورڈ","جنس","مرد","عورت","اکاؤنٹ بنائیں","ظاہری شکل","زبان","کھیل","سسٹم","روشن","تاریک","آدھی رات","مہروں کی حرکت","بند","تیز","ہموار","مائیک آن","مائیک خاموش","کیمرا آن","کیمرا آف","آواز بند","آواز بند ہے","کال چھوڑیں","ڈرا کی پیشکش","دستبردار","چالیں","گیم کا جائزہ","لاگ آؤٹ","مزید"],
  bn: ["হোম","খেলুন","বন্ধুরা","অনুশীলন","প্রোফাইল","সেটিংস","বিজ্ঞপ্তি","চ্যাট","সাইন আপ","লগ ইন","ইমেইল ঠিকানা","পাসওয়ার্ড","লিঙ্গ","পুরুষ","মহিলা","অ্যাকাউন্ট তৈরি","চেহারা","ভাষা","গেমপ্লে","সিস্টেম","হালকা","গাঢ়","মিডনাইট","ঘুঁটির অ্যানিমেশন","বন্ধ","দ্রুত","মসৃণ","মাইক চালু","মাইক নিঃশব্দ","ক্যামেরা চালু","ক্যামেরা বন্ধ","শব্দ বন্ধ","শব্দ বন্ধ আছে","কল ছাড়ুন","ড্র প্রস্তাব","হার মানুন","চাল","গেম পর্যালোচনা","লগ আউট","আরও"],
  ja: ["ホーム","対局","フレンド","練習","プロフィール","設定","通知","チャット","登録","ログイン","メールアドレス","パスワード","性別","男性","女性","アカウント作成","外観","言語","ゲームプレイ","システム","ライト","ダーク","ミッドナイト","駒のアニメーション","オフ","高速","滑らか","マイクオン","マイクミュート","カメラオン","カメラオフ","音声を遮断","音声遮断中","通話を退出","引き分けを提案","投了","指し手","棋譜を分析","ログアウト","その他"],
  ko: ["홈","플레이","친구","연습","프로필","설정","알림","채팅","가입","로그인","이메일 주소","비밀번호","성별","남성","여성","계정 만들기","화면 설정","언어","게임플레이","시스템","라이트","다크","미드나이트","기물 애니메이션","끄기","빠르게","부드럽게","마이크 켜짐","마이크 음소거","카메라 켜짐","카메라 꺼짐","소리 차단","소리 차단됨","통화 나가기","무승부 제안","기권","수","게임 리뷰","로그아웃","더보기"],
  id: ["Beranda","Main","Teman","Latihan","Profil","Pengaturan","Notifikasi","Obrolan","Daftar","Masuk","Alamat email","Kata sandi","Gender","Laki-laki","Perempuan","Buat akun","Tampilan","Bahasa","Permainan","Sistem","Terang","Gelap","Tengah Malam","Animasi Buah","Mati","Cepat","Halus","Mikrofon aktif","Mikrofon dibisukan","Kamera aktif","Kamera mati","Redam semua","Semua diredam","Keluar panggilan","Tawarkan remis","Menyerah","Langkah","Tinjau permainan","Keluar","Lainnya"],
  fa: ["خانه","بازی","دوستان","تمرین","نمایه","تنظیمات","اعلان‌ها","گفتگو","ثبت‌نام","ورود","نشانی ایمیل","گذرواژه","جنسیت","مرد","زن","ساخت حساب","ظاهر","زبان","بازی","سیستم","روشن","تیره","نیمه‌شب","حرکت مهره‌ها","خاموش","سریع","روان","میکروفن روشن","میکروفن بی‌صدا","دوربین روشن","دوربین خاموش","قطع صدا","صدا قطع است","ترک تماس","پیشنهاد تساوی","تسلیم","حرکت‌ها","مرور بازی","خروج","بیشتر"],
  pl: ["Start","Graj","Znajomi","Trening","Profil","Ustawienia","Powiadomienia","Czat","Zarejestruj się","Zaloguj się","Adres e-mail","Hasło","Płeć","Mężczyzna","Kobieta","Utwórz konto","Wygląd","Język","Rozgrywka","System","Jasny","Ciemny","Północ","Animacja figur","Wyłączona","Szybka","Płynna","Mikrofon włączony","Mikrofon wyciszony","Kamera włączona","Kamera wyłączona","Wycisz wszystko","Wyciszono","Opuść rozmowę","Zaproponuj remis","Poddaj się","Ruchy","Analiza partii","Wyloguj","Więcej"],
  vi: ["Trang chủ","Chơi","Bạn bè","Luyện tập","Hồ sơ","Cài đặt","Thông báo","Trò chuyện","Đăng ký","Đăng nhập","Địa chỉ email","Mật khẩu","Giới tính","Nam","Nữ","Tạo tài khoản","Giao diện","Ngôn ngữ","Lối chơi","Hệ thống","Sáng","Tối","Nửa đêm","Hoạt ảnh quân cờ","Tắt","Nhanh","Mượt","Mic bật","Mic tắt","Camera bật","Camera tắt","Tắt âm thanh","Đã tắt âm thanh","Rời cuộc gọi","Đề nghị hòa","Đầu hàng","Nước đi","Xem lại ván","Đăng xuất","Thêm"]
};

const labels = {
  en: "English", ar: "العربية", fr: "Français", es: "Español", de: "Deutsch", pt: "Português", it: "Italiano", nl: "Nederlands", tr: "Türkçe", ru: "Русский",
  "zh-CN": "简体中文", hi: "हिन्दी", ur: "اردو", bn: "বাংলা", ja: "日本語", ko: "한국어", id: "Bahasa Indonesia", fa: "فارسی", pl: "Polski", vi: "Tiếng Việt"
};

const dictionaries = Object.fromEntries(Object.entries(rows).map(([locale, values]) => [locale, Object.fromEntries(KEYS.map((key, index) => [key, values[index]]).filter(([, value]) => value))]));
export const languageOptions = Object.freeze(Object.keys(labels).map(code => Object.freeze({ code, name: labels[code] })));
const supported = new Set(languageOptions.map(option => option.code));

export function normalizeLocale(input, fallback = "en") {
  const raw = String(input || "").trim();
  if (supported.has(raw)) return raw;
  const lowered = raw.toLowerCase();
  if (lowered === "zh" || lowered.startsWith("zh-")) return "zh-CN";
  const base = raw.split("-")[0].toLowerCase();
  return supported.has(base) ? base : fallback;
}

export function detectPreferredLocale(languages = globalThis.navigator?.languages || [globalThis.navigator?.language]) {
  for (const language of languages || []) {
    const normalized = normalizeLocale(language, "");
    if (normalized) return normalized;
  }
  return "en";
}

export function directionForLocale(locale) {
  return ["ar", "fa", "ur"].includes(normalizeLocale(locale)) ? "rtl" : "ltr";
}

export function translate(locale, key, fallback = key) {
  const normalized = normalizeLocale(locale);
  return dictionaries[normalized]?.[key] || dictionaries.en[key] || fallback;
}
