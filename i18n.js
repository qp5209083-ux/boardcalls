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

const AUTH_KEYS = [
  "common.back","common.retry","common.continue","common.cancel","common.done","auth.language",
  "hero.eyebrow","hero.title","hero.body","welcome.eyebrow","welcome.title","welcome.body",
  "signup.eyebrow","signup.title","signup.body","signup.passwordHint","signup.agree","signup.already","signup.creating",
  "login.eyebrow","login.title","login.body","login.forgot","login.remember","login.logging","login.new",
  "recovery.title","recovery.body","recovery.sendCode","recovery.checkEmail","recovery.enterCode","recovery.newPassword","recovery.updated"
];

const authRows = {
  en: ["Back","Retry","Continue","Cancel","Done","Language","Chess, in good company","Play sharp. Stay connected.","Play chess and connect by chat or call.","Welcome to BoardCalls","Your move. Your way to connect.","Find an opponent and make every move count.","Start playing","Create your account","Your email is all you need to begin.","Use at least 8 characters.","I agree to the Terms of Play and Privacy Policy","Already a member?","Creating account…","Welcome back","Ready for your next game?","Log in with your account email.","Forgot password?","Remember me","Logging in…","New to BoardCalls?","Reset your password","We’ll email a secure 4-digit code.","Send reset code","Check your email","Enter your 4-digit code","Create a new password","Password updated"],
  ar: ["رجوع","إعادة المحاولة","متابعة","إلغاء","تم","اللغة","الشطرنج بصحبة رائعة","العب بذكاء. ابقَ متصلاً.","العب الشطرنج وتواصل بالدردشة أو المكالمة.","مرحباً بك في BoardCalls","نقلتك. تواصل بطريقتك.","اعثر على منافس واجعل كل نقلة مهمة.","ابدأ اللعب","أنشئ حسابك","يكفي بريدك الإلكتروني للبدء.","استخدم 8 أحرف على الأقل.","أوافق على شروط اللعب وسياسة الخصوصية","لديك حساب؟","جارٍ إنشاء الحساب…","مرحباً بعودتك","جاهز لمباراتك التالية؟","سجّل الدخول ببريد حسابك.","نسيت كلمة المرور؟","تذكرني","جارٍ تسجيل الدخول…","جديد في BoardCalls؟","إعادة تعيين كلمة المرور","سنرسل رمزاً آمناً من 4 أرقام.","إرسال رمز الاستعادة","تحقق من بريدك","أدخل الرمز المكون من 4 أرقام","أنشئ كلمة مرور جديدة","تم تحديث كلمة المرور"],
  fr: ["Retour","Réessayer","Continuer","Annuler","Terminé","Langue","Les échecs, bien accompagné","Jouez juste. Restez connecté.","Jouez et échangez par chat ou appel.","Bienvenue sur BoardCalls","À vous de jouer. Connectez-vous.","Trouvez un adversaire et faites compter chaque coup.","Commencez à jouer","Créez votre compte","Votre e-mail suffit pour commencer.","Utilisez au moins 8 caractères.","J’accepte les Conditions de jeu et la Politique de confidentialité","Déjà membre ?","Création…","Bon retour","Prêt pour votre prochaine partie ?","Connectez-vous avec votre e-mail.","Mot de passe oublié ?","Se souvenir de moi","Connexion…","Nouveau sur BoardCalls ?","Réinitialiser le mot de passe","Nous enverrons un code sécurisé à 4 chiffres.","Envoyer le code","Consultez votre e-mail","Saisissez le code à 4 chiffres","Nouveau mot de passe","Mot de passe mis à jour"],
  es: ["Atrás","Reintentar","Continuar","Cancelar","Listo","Idioma","Ajedrez en buena compañía","Juega con precisión. Sigue conectado.","Juega y conecta por chat o llamada.","Bienvenido a BoardCalls","Tu jugada. Tu forma de conectar.","Encuentra un rival y haz que cada jugada cuente.","Empieza a jugar","Crea tu cuenta","Solo necesitas tu correo para empezar.","Usa al menos 8 caracteres.","Acepto los Términos de juego y la Política de privacidad","¿Ya eres miembro?","Creando cuenta…","Bienvenido de nuevo","¿Listo para tu próxima partida?","Inicia sesión con tu correo.","¿Olvidaste tu contraseña?","Recordarme","Iniciando sesión…","¿Nuevo en BoardCalls?","Restablecer contraseña","Enviaremos un código seguro de 4 dígitos.","Enviar código","Revisa tu correo","Introduce el código de 4 dígitos","Crea una nueva contraseña","Contraseña actualizada"],
  de: ["Zurück","Erneut versuchen","Weiter","Abbrechen","Fertig","Sprache","Schach in guter Gesellschaft","Spiel stark. Bleib verbunden.","Spiele und verbinde dich per Chat oder Anruf.","Willkommen bei BoardCalls","Dein Zug. Deine Verbindung.","Finde einen Gegner und nutze jeden Zug.","Losspielen","Konto erstellen","Deine E-Mail reicht zum Start.","Mindestens 8 Zeichen verwenden.","Ich stimme den Spielbedingungen und der Datenschutzrichtlinie zu","Schon Mitglied?","Konto wird erstellt…","Willkommen zurück","Bereit für die nächste Partie?","Melde dich mit deiner E-Mail an.","Passwort vergessen?","Angemeldet bleiben","Anmeldung…","Neu bei BoardCalls?","Passwort zurücksetzen","Wir senden einen sicheren 4-stelligen Code.","Code senden","E-Mail prüfen","4-stelligen Code eingeben","Neues Passwort erstellen","Passwort aktualisiert"],
  pt: ["Voltar","Tentar novamente","Continuar","Cancelar","Concluído","Idioma","Xadrez em boa companhia","Jogue bem. Mantenha-se ligado.","Jogue e comunique por chat ou chamada.","Bem-vindo ao BoardCalls","A sua jogada. A sua forma de ligar.","Encontre um adversário e faça cada jogada contar.","Começar a jogar","Criar a sua conta","Só precisa do seu e-mail para começar.","Use pelo menos 8 caracteres.","Aceito os Termos de Jogo e a Política de Privacidade","Já é membro?","A criar conta…","Bem-vindo de volta","Pronto para a próxima partida?","Entre com o e-mail da sua conta.","Esqueceu a palavra-passe?","Lembrar-me","A entrar…","Novo no BoardCalls?","Redefinir palavra-passe","Enviaremos um código seguro de 4 dígitos.","Enviar código","Verifique o seu e-mail","Introduza o código de 4 dígitos","Criar nova palavra-passe","Palavra-passe atualizada"],
  it: ["Indietro","Riprova","Continua","Annulla","Fatto","Lingua","Scacchi in buona compagnia","Gioca bene. Resta connesso.","Gioca e comunica via chat o chiamata.","Benvenuto su BoardCalls","La tua mossa. Il tuo modo di connetterti.","Trova un avversario e fai contare ogni mossa.","Inizia a giocare","Crea il tuo account","Basta la tua email per iniziare.","Usa almeno 8 caratteri.","Accetto i Termini di gioco e l’Informativa sulla privacy","Hai già un account?","Creazione account…","Bentornato","Pronto per la prossima partita?","Accedi con la tua email.","Password dimenticata?","Ricordami","Accesso…","Nuovo su BoardCalls?","Reimposta password","Invieremo un codice sicuro di 4 cifre.","Invia codice","Controlla la tua email","Inserisci il codice di 4 cifre","Crea una nuova password","Password aggiornata"],
  nl: ["Terug","Opnieuw proberen","Doorgaan","Annuleren","Klaar","Taal","Schaken in goed gezelschap","Speel scherp. Blijf verbonden.","Speel en praat via chat of oproep.","Welkom bij BoardCalls","Jouw zet. Jouw manier van verbinden.","Vind een tegenstander en laat elke zet tellen.","Begin met spelen","Maak je account","Je e-mail is genoeg om te beginnen.","Gebruik minimaal 8 tekens.","Ik ga akkoord met de Spelvoorwaarden en het Privacybeleid","Al lid?","Account maken…","Welkom terug","Klaar voor je volgende partij?","Log in met je e-mailadres.","Wachtwoord vergeten?","Onthoud mij","Inloggen…","Nieuw bij BoardCalls?","Wachtwoord herstellen","We sturen een veilige code van 4 cijfers.","Code verzenden","Controleer je e-mail","Voer de 4-cijferige code in","Nieuw wachtwoord maken","Wachtwoord bijgewerkt"],
  tr: ["Geri","Tekrar dene","Devam","İptal","Bitti","Dil","İyi bir ortamda satranç","Keskin oyna. Bağlı kal.","Satranç oyna, sohbet veya aramayla bağlan.","BoardCalls’a hoş geldin","Hamlen. Bağlanma şeklin.","Bir rakip bul ve her hamleyi değerlendir.","Oynamaya başla","Hesabını oluştur","Başlamak için e-postan yeterli.","En az 8 karakter kullan.","Oyun Şartları ve Gizlilik Politikasını kabul ediyorum","Zaten üye misin?","Hesap oluşturuluyor…","Tekrar hoş geldin","Sonraki oyuna hazır mısın?","Hesap e-postanla giriş yap.","Şifreni mi unuttun?","Beni hatırla","Giriş yapılıyor…","BoardCalls’da yeni misin?","Şifreyi sıfırla","Güvenli 4 haneli kod göndereceğiz.","Kodu gönder","E-postanı kontrol et","4 haneli kodu gir","Yeni şifre oluştur","Şifre güncellendi"],
  ru: ["Назад","Повторить","Продолжить","Отмена","Готово","Язык","Шахматы в хорошей компании","Играйте точно. Оставайтесь на связи.","Играйте и общайтесь в чате или звонке.","Добро пожаловать в BoardCalls","Ваш ход. Ваш способ общения.","Найдите соперника и цените каждый ход.","Начать игру","Создать аккаунт","Для начала нужен только e-mail.","Используйте не менее 8 символов.","Я принимаю Правила игры и Политику конфиденциальности","Уже есть аккаунт?","Создание аккаунта…","С возвращением","Готовы к следующей партии?","Войдите с e-mail аккаунта.","Забыли пароль?","Запомнить меня","Вход…","Впервые в BoardCalls?","Сбросить пароль","Мы отправим безопасный 4-значный код.","Отправить код","Проверьте почту","Введите 4-значный код","Создать новый пароль","Пароль обновлён"],
  "zh-CN": ["返回","重试","继续","取消","完成","语言","与好友一起下棋","精准落子，保持连接。","通过聊天或通话边下棋边交流。","欢迎来到 BoardCalls","你的回合，你的连接方式。","寻找对手，让每一步都有意义。","开始下棋","创建账户","只需邮箱即可开始。","至少使用 8 个字符。","我同意游戏条款和隐私政策","已有账户？","正在创建账户…","欢迎回来","准备好下一局了吗？","使用账户邮箱登录。","忘记密码？","记住我","正在登录…","初次使用 BoardCalls？","重置密码","我们会发送安全的 4 位代码。","发送代码","查看邮箱","输入 4 位代码","创建新密码","密码已更新"],
  hi: ["वापस","फिर कोशिश करें","जारी रखें","रद्द करें","हो गया","भाषा","अच्छे साथ में शतरंज","तेज़ खेलें। जुड़े रहें।","शतरंज खेलें और चैट या कॉल से जुड़ें।","BoardCalls में आपका स्वागत है","आपकी चाल। जुड़ने का आपका तरीका।","प्रतिद्वंद्वी खोजें और हर चाल को अहम बनाएं।","खेलना शुरू करें","अपना खाता बनाएं","शुरू करने के लिए आपका ईमेल पर्याप्त है।","कम से कम 8 अक्षर रखें।","मैं खेल की शर्तों और गोपनीयता नीति से सहमत हूँ","पहले से सदस्य हैं?","खाता बन रहा है…","फिर से स्वागत है","अगले गेम के लिए तैयार?","अपने खाते के ईमेल से लॉग इन करें।","पासवर्ड भूल गए?","मुझे याद रखें","लॉग इन हो रहा है…","BoardCalls पर नए हैं?","पासवर्ड रीसेट करें","हम सुरक्षित 4 अंकों का कोड भेजेंगे।","कोड भेजें","अपना ईमेल देखें","4 अंकों का कोड डालें","नया पासवर्ड बनाएं","पासवर्ड अपडेट हुआ"],
  ur: ["واپس","دوبارہ کوشش کریں","جاری رکھیں","منسوخ","مکمل","زبان","اچھی صحبت میں شطرنج","بہتر کھیلیں۔ جڑے رہیں۔","شطرنج کھیلیں اور چیٹ یا کال سے جڑیں۔","BoardCalls میں خوش آمدید","آپ کی چال۔ رابطے کا آپ کا طریقہ۔","حریف تلاش کریں اور ہر چال اہم بنائیں۔","کھیلنا شروع کریں","اپنا اکاؤنٹ بنائیں","شروع کرنے کے لیے ای میل کافی ہے۔","کم از کم 8 حروف استعمال کریں۔","میں کھیل کی شرائط اور رازداری کی پالیسی سے متفق ہوں","پہلے سے رکن ہیں؟","اکاؤنٹ بن رہا ہے…","دوبارہ خوش آمدید","اگلے کھیل کے لیے تیار؟","اپنے اکاؤنٹ ای میل سے لاگ ان کریں۔","پاس ورڈ بھول گئے؟","مجھے یاد رکھیں","لاگ ان ہو رہا ہے…","BoardCalls پر نئے ہیں؟","پاس ورڈ ری سیٹ کریں","ہم محفوظ 4 ہندسوں کا کوڈ بھیجیں گے۔","کوڈ بھیجیں","اپنی ای میل دیکھیں","4 ہندسوں کا کوڈ درج کریں","نیا پاس ورڈ بنائیں","پاس ورڈ اپ ڈیٹ ہو گیا"],
  bn: ["ফিরে যান","আবার চেষ্টা করুন","চালিয়ে যান","বাতিল","সম্পন্ন","ভাষা","ভালো সঙ্গের দাবা","তীক্ষ্ণ খেলুন। সংযুক্ত থাকুন।","দাবা খেলুন এবং চ্যাট বা কলে যুক্ত থাকুন।","BoardCalls-এ স্বাগতম","আপনার চাল। আপনার সংযোগের ধরন।","প্রতিপক্ষ খুঁজুন এবং প্রতিটি চালকে মূল্য দিন।","খেলা শুরু করুন","আপনার অ্যাকাউন্ট তৈরি করুন","শুরু করতে শুধু ইমেইলই যথেষ্ট।","কমপক্ষে ৮টি অক্ষর ব্যবহার করুন।","আমি খেলার শর্ত ও গোপনীয়তা নীতিতে সম্মত","ইতিমধ্যে সদস্য?","অ্যাকাউন্ট তৈরি হচ্ছে…","আবার স্বাগতম","পরের খেলার জন্য প্রস্তুত?","অ্যাকাউন্টের ইমেইল দিয়ে লগ ইন করুন।","পাসওয়ার্ড ভুলে গেছেন?","আমাকে মনে রাখুন","লগ ইন হচ্ছে…","BoardCalls-এ নতুন?","পাসওয়ার্ড রিসেট করুন","আমরা নিরাপদ ৪ সংখ্যার কোড পাঠাব।","কোড পাঠান","ইমেইল দেখুন","৪ সংখ্যার কোড লিখুন","নতুন পাসওয়ার্ড তৈরি করুন","পাসওয়ার্ড আপডেট হয়েছে"],
  ja: ["戻る","再試行","続ける","キャンセル","完了","言語","仲間と楽しむチェス","鋭く指して、つながろう。","チェスをしながらチャットや通話で交流できます。","BoardCallsへようこそ","あなたの手。あなたらしいつながり方。","対戦相手を見つけ、一手一手を大切に。","プレイを始める","アカウントを作成","メールアドレスだけで始められます。","8文字以上を使用してください。","利用規約とプライバシーポリシーに同意します","すでに登録済みですか？","アカウント作成中…","おかえりなさい","次の対局の準備はできましたか？","登録メールでログインしてください。","パスワードを忘れた場合","ログイン状態を保存","ログイン中…","BoardCallsは初めてですか？","パスワードをリセット","安全な4桁コードを送信します。","コードを送信","メールを確認","4桁コードを入力","新しいパスワードを作成","パスワードを更新しました"],
  ko: ["뒤로","다시 시도","계속","취소","완료","언어","좋은 사람들과 즐기는 체스","정확하게 두고 계속 연결하세요.","체스를 두며 채팅이나 통화로 소통하세요.","BoardCalls에 오신 것을 환영합니다","당신의 수, 당신의 연결 방식.","상대를 찾고 모든 수를 의미 있게 두세요.","게임 시작","계정 만들기","이메일만 있으면 시작할 수 있습니다.","8자 이상 사용하세요.","게임 약관과 개인정보 처리방침에 동의합니다","이미 회원인가요?","계정 생성 중…","다시 오신 것을 환영합니다","다음 게임을 준비하셨나요?","계정 이메일로 로그인하세요.","비밀번호를 잊으셨나요?","로그인 유지","로그인 중…","BoardCalls이 처음인가요?","비밀번호 재설정","안전한 4자리 코드를 보내드립니다.","코드 보내기","이메일 확인","4자리 코드 입력","새 비밀번호 만들기","비밀번호가 변경되었습니다"],
  id: ["Kembali","Coba lagi","Lanjut","Batal","Selesai","Bahasa","Catur bersama teman baik","Main tajam. Tetap terhubung.","Main catur dan terhubung lewat chat atau panggilan.","Selamat datang di BoardCalls","Giliranmu. Caramu terhubung.","Temukan lawan dan buat setiap langkah berarti.","Mulai bermain","Buat akunmu","Cukup gunakan email untuk memulai.","Gunakan minimal 8 karakter.","Saya menyetujui Ketentuan Bermain dan Kebijakan Privasi","Sudah punya akun?","Membuat akun…","Selamat datang kembali","Siap untuk permainan berikutnya?","Masuk dengan email akunmu.","Lupa kata sandi?","Ingat saya","Sedang masuk…","Baru di BoardCalls?","Atur ulang kata sandi","Kami akan mengirim kode aman 4 digit.","Kirim kode","Periksa emailmu","Masukkan kode 4 digit","Buat kata sandi baru","Kata sandi diperbarui"],
  fa: ["بازگشت","تلاش دوباره","ادامه","لغو","انجام شد","زبان","شطرنج در جمع خوب","دقیق بازی کنید. متصل بمانید.","شطرنج بازی کنید و با چت یا تماس در ارتباط باشید.","به BoardCalls خوش آمدید","نوبت شما. روش ارتباط شما.","حریف پیدا کنید و هر حرکت را مهم کنید.","شروع بازی","حساب خود را بسازید","برای شروع فقط ایمیل لازم است.","حداقل ۸ نویسه استفاده کنید.","با شرایط بازی و سیاست حریم خصوصی موافقم","قبلاً عضو شده‌اید؟","در حال ساخت حساب…","خوش آمدید","برای بازی بعدی آماده‌اید؟","با ایمیل حساب وارد شوید.","گذرواژه را فراموش کرده‌اید؟","مرا به خاطر بسپار","در حال ورود…","تازه وارد BoardCalls شده‌اید؟","بازنشانی گذرواژه","یک کد امن ۴ رقمی می‌فرستیم.","ارسال کد","ایمیل خود را بررسی کنید","کد ۴ رقمی را وارد کنید","گذرواژه جدید بسازید","گذرواژه به‌روز شد"],
  pl: ["Wstecz","Spróbuj ponownie","Kontynuuj","Anuluj","Gotowe","Język","Szachy w dobrym towarzystwie","Graj precyzyjnie. Bądź w kontakcie.","Graj w szachy i rozmawiaj na czacie lub przez połączenie.","Witamy w BoardCalls","Twój ruch. Twój sposób kontaktu.","Znajdź przeciwnika i wykorzystaj każdy ruch.","Zacznij grać","Utwórz konto","Do rozpoczęcia wystarczy e-mail.","Użyj co najmniej 8 znaków.","Akceptuję Zasady gry i Politykę prywatności","Masz już konto?","Tworzenie konta…","Witamy ponownie","Gotowy na kolejną partię?","Zaloguj się adresem e-mail konta.","Nie pamiętasz hasła?","Zapamiętaj mnie","Logowanie…","Nowy w BoardCalls?","Zresetuj hasło","Wyślemy bezpieczny 4-cyfrowy kod.","Wyślij kod","Sprawdź e-mail","Wpisz 4-cyfrowy kod","Utwórz nowe hasło","Hasło zaktualizowane"],
  vi: ["Quay lại","Thử lại","Tiếp tục","Hủy","Xong","Ngôn ngữ","Cờ vua cùng bạn bè","Chơi sắc bén. Luôn kết nối.","Chơi cờ và kết nối qua chat hoặc cuộc gọi.","Chào mừng đến BoardCalls","Lượt của bạn. Cách bạn kết nối.","Tìm đối thủ và làm cho mỗi nước đi có ý nghĩa.","Bắt đầu chơi","Tạo tài khoản","Chỉ cần email để bắt đầu.","Dùng ít nhất 8 ký tự.","Tôi đồng ý với Điều khoản chơi và Chính sách quyền riêng tư","Đã có tài khoản?","Đang tạo tài khoản…","Chào mừng trở lại","Sẵn sàng cho ván tiếp theo?","Đăng nhập bằng email tài khoản.","Quên mật khẩu?","Ghi nhớ tôi","Đang đăng nhập…","Mới dùng BoardCalls?","Đặt lại mật khẩu","Chúng tôi sẽ gửi mã an toàn gồm 4 chữ số.","Gửi mã","Kiểm tra email","Nhập mã 4 chữ số","Tạo mật khẩu mới","Đã cập nhật mật khẩu"]
};

const UI_KEYS = [
  "settings.appAppearance","board.theme","board.themeHelp","board.updated","game.liveMatch","game.yourTurn","game.opponentThinking","game.rematch","call.connected","call.reconnecting",
  "friends.requests","friends.add","common.accept","common.decline","common.remove","common.block","common.challenge","profile.rating","profile.wins","profile.losses","profile.games","profile.history",
  "result.victory","result.defeat","result.drawn","review.accuracy","review.opening","review.middlegame","review.endgame","review.best","review.mistake","review.blunder","settings.changePassword"
];

const uiRows = {
  en: ["App Appearance","Chessboard Theme","Choose the board used in games, practice, and review.","Chessboard theme updated","Live match","Your turn","Opponent is thinking","Rematch","Connected","Reconnecting…","Friend requests","Add friend","Accept","Decline","Remove","Block","Challenge","Rating","Wins","Losses","Games","Match history","Victory","Defeat","Game drawn","Accuracy","Opening","Middlegame","Endgame","Best","Mistake","Blunder","Change Password"],
  ar: ["مظهر التطبيق","مظهر رقعة الشطرنج","اختر الرقعة المستخدمة في المباريات والتدريب والمراجعة.","تم تحديث مظهر الرقعة","مباراة مباشرة","دورك","المنافس يفكر","إعادة المباراة","متصل","إعادة الاتصال…","طلبات الصداقة","إضافة صديق","قبول","رفض","إزالة","حظر","تحدي","التصنيف","الانتصارات","الخسائر","المباريات","سجل المباريات","فوز","هزيمة","تعادل","الدقة","الافتتاح","وسط اللعب","نهاية اللعب","الأفضل","خطأ","خطأ فادح","تغيير كلمة المرور"],
  fr: ["Apparence de l’application","Thème de l’échiquier","Choisissez l’échiquier des parties, de l’entraînement et de l’analyse.","Thème de l’échiquier mis à jour","Partie en direct","À vous de jouer","L’adversaire réfléchit","Revanche","Connecté","Reconnexion…","Demandes d’amis","Ajouter un ami","Accepter","Refuser","Supprimer","Bloquer","Défier","Classement","Victoires","Défaites","Parties","Historique des parties","Victoire","Défaite","Partie nulle","Précision","Ouverture","Milieu de partie","Finale","Meilleur","Erreur","Gaffe","Changer le mot de passe"],
  es: ["Apariencia de la aplicación","Tema del tablero","Elige el tablero para partidas, práctica y revisión.","Tema del tablero actualizado","Partida en vivo","Tu turno","El rival está pensando","Revancha","Conectado","Reconectando…","Solicitudes de amistad","Añadir amigo","Aceptar","Rechazar","Eliminar","Bloquear","Desafiar","Puntuación","Victorias","Derrotas","Partidas","Historial de partidas","Victoria","Derrota","Tablas","Precisión","Apertura","Medio juego","Final","Mejor","Error","Grave error","Cambiar contraseña"],
  de: ["App-Darstellung","Brettdesign","Wähle das Brett für Partien, Training und Analyse.","Brettdesign aktualisiert","Live-Partie","Du bist am Zug","Gegner denkt nach","Revanche","Verbunden","Verbindung wird wiederhergestellt…","Freundschaftsanfragen","Freund hinzufügen","Annehmen","Ablehnen","Entfernen","Blockieren","Herausfordern","Wertung","Siege","Niederlagen","Partien","Partieverlauf","Sieg","Niederlage","Remis","Genauigkeit","Eröffnung","Mittelspiel","Endspiel","Bester","Fehler","Patzer","Passwort ändern"],
  pt: ["Aparência da aplicação","Tema do tabuleiro","Escolha o tabuleiro usado em jogos, treino e análise.","Tema do tabuleiro atualizado","Partida ao vivo","A sua vez","O adversário está a pensar","Revanche","Ligado","A restabelecer ligação…","Pedidos de amizade","Adicionar amigo","Aceitar","Recusar","Remover","Bloquear","Desafiar","Classificação","Vitórias","Derrotas","Partidas","Histórico de partidas","Vitória","Derrota","Empate","Precisão","Abertura","Meio-jogo","Final","Melhor","Erro","Erro grave","Alterar palavra-passe"],
  it: ["Aspetto dell’app","Tema scacchiera","Scegli la scacchiera per partite, allenamento e analisi.","Tema scacchiera aggiornato","Partita dal vivo","Tocca a te","L’avversario sta pensando","Rivincita","Connesso","Riconnessione…","Richieste di amicizia","Aggiungi amico","Accetta","Rifiuta","Rimuovi","Blocca","Sfida","Punteggio","Vittorie","Sconfitte","Partite","Cronologia partite","Vittoria","Sconfitta","Patta","Precisione","Apertura","Mediogioco","Finale","Migliore","Errore","Svista grave","Cambia password"],
  nl: ["App-weergave","Bordthema","Kies het bord voor partijen, oefenen en analyse.","Bordthema bijgewerkt","Livepartij","Jij bent aan zet","Tegenstander denkt na","Rematch","Verbonden","Opnieuw verbinden…","Vriendschapsverzoeken","Vriend toevoegen","Accepteren","Weigeren","Verwijderen","Blokkeren","Uitdagen","Rating","Overwinningen","Nederlagen","Partijen","Partijgeschiedenis","Overwinning","Nederlaag","Remise","Nauwkeurigheid","Opening","Middenspel","Eindspel","Beste","Fout","Blunder","Wachtwoord wijzigen"],
  tr: ["Uygulama görünümü","Tahta teması","Oyun, pratik ve incelemede kullanılacak tahtayı seç.","Tahta teması güncellendi","Canlı oyun","Sıra sende","Rakip düşünüyor","Rövanş","Bağlandı","Yeniden bağlanıyor…","Arkadaşlık istekleri","Arkadaş ekle","Kabul et","Reddet","Kaldır","Engelle","Meydan oku","Puan","Galibiyet","Mağlubiyet","Oyunlar","Oyun geçmişi","Zafer","Mağlubiyet","Oyun berabere","Doğruluk","Açılış","Oyun ortası","Oyun sonu","En iyi","Hata","Büyük hata","Şifreyi değiştir"],
  ru: ["Оформление приложения","Тема доски","Выберите доску для партий, тренировки и анализа.","Тема доски обновлена","Живая партия","Ваш ход","Соперник думает","Реванш","Подключено","Переподключение…","Заявки в друзья","Добавить друга","Принять","Отклонить","Удалить","Заблокировать","Вызвать","Рейтинг","Победы","Поражения","Партии","История партий","Победа","Поражение","Ничья","Точность","Дебют","Миттельшпиль","Эндшпиль","Лучший","Ошибка","Грубая ошибка","Изменить пароль"],
  "zh-CN": ["应用外观","棋盘主题","选择对局、练习和复盘使用的棋盘。","棋盘主题已更新","实时对局","轮到你了","对手正在思考","再来一局","已连接","正在重新连接…","好友请求","添加好友","接受","拒绝","移除","屏蔽","挑战","等级分","胜局","负局","对局","对局记录","胜利","失败","和棋","准确率","开局","中局","残局","最佳","错误","严重错误","更改密码"],
  hi: ["ऐप का रूप","बोर्ड थीम","गेम, अभ्यास और समीक्षा के लिए बोर्ड चुनें।","बोर्ड थीम अपडेट हुई","लाइव गेम","आपकी चाल","प्रतिद्वंद्वी सोच रहा है","फिर खेलें","कनेक्टेड","फिर जुड़ रहा है…","मित्र अनुरोध","मित्र जोड़ें","स्वीकार करें","अस्वीकार करें","हटाएं","ब्लॉक करें","चुनौती दें","रेटिंग","जीत","हार","गेम","मैच इतिहास","विजय","पराजय","गेम ड्रॉ","सटीकता","ओपनिंग","मिडिलगेम","एंडगेम","सर्वश्रेष्ठ","गलती","बड़ी गलती","पासवर्ड बदलें"],
  ur: ["ایپ کی ظاہری شکل","بورڈ تھیم","کھیل، مشق اور جائزے کے لیے بورڈ منتخب کریں۔","بورڈ تھیم اپ ڈیٹ ہو گئی","براہ راست کھیل","آپ کی باری","حریف سوچ رہا ہے","دوبارہ کھیلیں","منسلک","دوبارہ جڑ رہا ہے…","دوستی کی درخواستیں","دوست شامل کریں","قبول","انکار","ہٹائیں","بلاک","چیلنج","ریٹنگ","جیت","ہار","کھیل","میچ کی تاریخ","فتح","شکست","کھیل ڈرا","درستگی","آغاز","درمیانی کھیل","اختتامی کھیل","بہترین","غلطی","بڑی غلطی","پاس ورڈ تبدیل کریں"],
  bn: ["অ্যাপের চেহারা","বোর্ড থিম","খেলা, অনুশীলন ও পর্যালোচনার বোর্ড বেছে নিন।","বোর্ড থিম আপডেট হয়েছে","লাইভ খেলা","আপনার চাল","প্রতিপক্ষ ভাবছে","আবার খেলুন","সংযুক্ত","পুনরায় সংযোগ হচ্ছে…","বন্ধুত্বের অনুরোধ","বন্ধু যোগ করুন","গ্রহণ","প্রত্যাখ্যান","সরান","ব্লক","চ্যালেঞ্জ","রেটিং","জয়","হার","খেলা","ম্যাচ ইতিহাস","বিজয়","পরাজয়","খেলা ড্র","নির্ভুলতা","ওপেনিং","মিডলগেম","এন্ডগেম","সেরা","ভুল","বড় ভুল","পাসওয়ার্ড পরিবর্তন"],
  ja: ["アプリの外観","盤面テーマ","対局・練習・分析で使う盤面を選びます。","盤面テーマを更新しました","ライブ対局","あなたの手番","相手が考えています","再戦","接続済み","再接続中…","フレンド申請","フレンド追加","承認","拒否","削除","ブロック","挑戦","レーティング","勝ち","負け","対局","対局履歴","勝利","敗北","引き分け","精度","序盤","中盤","終盤","最善","ミス","大悪手","パスワード変更"],
  ko: ["앱 화면","보드 테마","게임, 연습, 리뷰에 사용할 보드를 선택하세요.","보드 테마가 변경되었습니다","실시간 게임","당신의 차례","상대가 생각 중입니다","재대결","연결됨","재연결 중…","친구 요청","친구 추가","수락","거절","삭제","차단","도전","레이팅","승리","패배","게임","경기 기록","승리","패배","무승부","정확도","오프닝","미들게임","엔드게임","최선","실수","블런더","비밀번호 변경"],
  id: ["Tampilan aplikasi","Tema papan","Pilih papan untuk permainan, latihan, dan ulasan.","Tema papan diperbarui","Game langsung","Giliranmu","Lawan sedang berpikir","Main ulang","Terhubung","Menghubungkan ulang…","Permintaan teman","Tambah teman","Terima","Tolak","Hapus","Blokir","Tantang","Rating","Menang","Kalah","Game","Riwayat pertandingan","Menang","Kalah","Game remis","Akurasi","Pembukaan","Pertengahan","Akhir","Terbaik","Kesalahan","Blunder","Ubah kata sandi"],
  fa: ["ظاهر برنامه","پوسته صفحه شطرنج","صفحه بازی، تمرین و مرور را انتخاب کنید.","پوسته صفحه به‌روز شد","بازی زنده","نوبت شما","حریف در حال فکر است","بازی دوباره","متصل","اتصال دوباره…","درخواست‌های دوستی","افزودن دوست","پذیرش","رد","حذف","مسدود کردن","چالش","امتیاز","بردها","باخت‌ها","بازی‌ها","تاریخچه بازی","پیروزی","شکست","بازی مساوی","دقت","شروع بازی","وسط بازی","آخر بازی","بهترین","اشتباه","اشتباه بزرگ","تغییر گذرواژه"],
  pl: ["Wygląd aplikacji","Motyw szachownicy","Wybierz planszę do partii, treningu i analizy.","Motyw szachownicy zaktualizowany","Partia na żywo","Twój ruch","Przeciwnik myśli","Rewanż","Połączono","Ponowne łączenie…","Zaproszenia do znajomych","Dodaj znajomego","Akceptuj","Odrzuć","Usuń","Zablokuj","Rzuć wyzwanie","Ranking","Wygrane","Przegrane","Partie","Historia partii","Zwycięstwo","Porażka","Remis","Dokładność","Debiut","Gra środkowa","Końcówka","Najlepszy","Błąd","Poważny błąd","Zmień hasło"],
  vi: ["Giao diện ứng dụng","Chủ đề bàn cờ","Chọn bàn cờ dùng cho ván đấu, luyện tập và xem lại.","Đã cập nhật chủ đề bàn cờ","Ván đấu trực tiếp","Lượt của bạn","Đối thủ đang suy nghĩ","Đấu lại","Đã kết nối","Đang kết nối lại…","Lời mời kết bạn","Thêm bạn","Chấp nhận","Từ chối","Xóa","Chặn","Thách đấu","Xếp hạng","Thắng","Thua","Ván đấu","Lịch sử đấu","Chiến thắng","Thất bại","Ván hòa","Độ chính xác","Khai cuộc","Trung cuộc","Tàn cuộc","Tốt nhất","Sai lầm","Sai lầm nghiêm trọng","Đổi mật khẩu"]
};

const EXTRA_KEYS = ["welcome.presence","welcome.presenceDetail","welcome.playersOnline","welcome.termsPrefix","legal.terms","legal.privacy"];
const extraRows = {
  en: ["Live BoardCalls presence","Signed-in players currently connected","players online","By continuing, you agree to BoardCalls’","Terms of Play","Privacy Policy"],
  ar: ["الحضور المباشر في BoardCalls","اللاعبون المسجلون والمتصلون الآن","لاعبون متصلون","بالمتابعة، أنت توافق على","شروط اللعب","سياسة الخصوصية"],
  fr: ["Présence BoardCalls en direct","Joueurs connectés actuellement","joueurs en ligne","En continuant, vous acceptez les","Conditions de jeu","Politique de confidentialité"],
  es: ["Presencia en vivo de BoardCalls","Jugadores conectados en este momento","jugadores en línea","Al continuar, aceptas los","Términos de juego","Política de privacidad"],
  de: ["BoardCalls-Livepräsenz","Aktuell angemeldete Spieler","Spieler online","Wenn du fortfährst, stimmst du den","Spielbedingungen","Datenschutzrichtlinie"],
  pt: ["Presença em direto no BoardCalls","Jogadores com sessão iniciada e ligados","jogadores online","Ao continuar, aceita os","Termos de Jogo","Política de Privacidade"],
  it: ["Presenza BoardCalls in diretta","Giocatori connessi in questo momento","giocatori online","Continuando accetti i","Termini di gioco","Informativa sulla privacy"],
  nl: ["Live aanwezigheid op BoardCalls","Spelers die nu verbonden zijn","spelers online","Door verder te gaan ga je akkoord met de","Spelvoorwaarden","Privacybeleid"],
  tr: ["Canlı BoardCalls katılımı","Şu anda bağlı olan oyuncular","oyuncu çevrimiçi","Devam ederek şunları kabul edersiniz:","Oyun Koşulları","Gizlilik Politikası"],
  ru: ["Игроки BoardCalls онлайн","Игроки, подключённые сейчас","игроков онлайн","Продолжая, вы принимаете","Условия игры","Политику конфиденциальности"],
  "zh-CN": ["BoardCalls 在线状态","当前已登录并连接的玩家","位玩家在线","继续即表示你同意 BoardCalls 的","游戏条款","隐私政策"],
  hi: ["BoardCalls लाइव उपस्थिति","अभी जुड़े हुए साइन-इन खिलाड़ी","खिलाड़ी ऑनलाइन","आगे बढ़कर आप सहमत होते हैं","खेल की शर्तें","गोपनीयता नीति"],
  ur: ["BoardCalls کی براہ راست موجودگی","اس وقت منسلک کھلاڑی","کھلاڑی آن لائن","جاری رکھ کر آپ اتفاق کرتے ہیں","کھیل کی شرائط","رازداری کی پالیسی"],
  bn: ["BoardCalls লাইভ উপস্থিতি","এই মুহূর্তে সংযুক্ত খেলোয়াড়","জন খেলোয়াড় অনলাইনে","চালিয়ে গেলে আপনি সম্মত হচ্ছেন","খেলার শর্তাবলি","গোপনীয়তা নীতি"],
  ja: ["BoardCalls ライブ状況","現在接続中のログイン済みプレイヤー","人がオンライン","続行すると、BoardCalls の次の内容に同意したことになります：","プレイ規約","プライバシーポリシー"],
  ko: ["BoardCalls 실시간 접속","현재 접속 중인 로그인 플레이어","명 온라인","계속하면 BoardCalls의 다음 내용에 동의합니다:","플레이 약관","개인정보 처리방침"],
  id: ["Kehadiran langsung BoardCalls","Pemain masuk yang sedang terhubung","pemain online","Dengan melanjutkan, Anda menyetujui","Ketentuan Bermain","Kebijakan Privasi"],
  fa: ["حضور زنده در BoardCalls","بازیکنان واردشده و متصل","بازیکن آنلاین","با ادامه دادن، می‌پذیرید:","شرایط بازی","سیاست حریم خصوصی"],
  pl: ["Gracze BoardCalls online","Zalogowani gracze połączeni teraz","graczy online","Kontynuując, akceptujesz","Warunki gry","Politykę prywatności"],
  vi: ["Hiện diện trực tiếp trên BoardCalls","Người chơi đã đăng nhập đang kết nối","người chơi trực tuyến","Khi tiếp tục, bạn đồng ý với","Điều khoản chơi","Chính sách quyền riêng tư"]
};

const SETTINGS_KEYS = ["settings.account","settings.audio","settings.privacy","settings.blocked","settings.email","settings.username","settings.country"];
const settingsRows = {
  en: ["Account","Audio & camera","Privacy","Blocked users","Email address","Username","Country"],
  ar: ["الحساب","الصوت والكاميرا","الخصوصية","المستخدمون المحظورون","البريد الإلكتروني","اسم المستخدم","البلد"],
  fr: ["Compte","Audio et caméra","Confidentialité","Utilisateurs bloqués","Adresse e-mail","Nom d’utilisateur","Pays"],
  es: ["Cuenta","Audio y cámara","Privacidad","Usuarios bloqueados","Correo electrónico","Nombre de usuario","País"],
  de: ["Konto","Audio & Kamera","Datenschutz","Blockierte Nutzer","E-Mail-Adresse","Benutzername","Land"],
  pt: ["Conta","Áudio e câmara","Privacidade","Utilizadores bloqueados","Endereço de e-mail","Nome de utilizador","País"],
  it: ["Account","Audio e fotocamera","Privacy","Utenti bloccati","Indirizzo email","Nome utente","Paese"],
  nl: ["Account","Audio en camera","Privacy","Geblokkeerde gebruikers","E-mailadres","Gebruikersnaam","Land"],
  tr: ["Hesap","Ses ve kamera","Gizlilik","Engellenen kullanıcılar","E-posta adresi","Kullanıcı adı","Ülke"],
  ru: ["Аккаунт","Аудио и камера","Конфиденциальность","Заблокированные пользователи","Электронная почта","Имя пользователя","Страна"],
  "zh-CN": ["账户","音频和摄像头","隐私","已屏蔽用户","电子邮箱","用户名","国家/地区"],
  hi: ["खाता","ऑडियो और कैमरा","गोपनीयता","ब्लॉक किए गए उपयोगकर्ता","ईमेल पता","उपयोगकर्ता नाम","देश"],
  ur: ["اکاؤنٹ","آڈیو اور کیمرا","رازداری","بلاک شدہ صارفین","ای میل پتہ","صارف نام","ملک"],
  bn: ["অ্যাকাউন্ট","অডিও ও ক্যামেরা","গোপনীয়তা","ব্লক করা ব্যবহারকারী","ইমেইল ঠিকানা","ব্যবহারকারীর নাম","দেশ"],
  ja: ["アカウント","音声とカメラ","プライバシー","ブロックしたユーザー","メールアドレス","ユーザー名","国"],
  ko: ["계정","오디오 및 카메라","개인정보","차단한 사용자","이메일 주소","사용자 이름","국가"],
  id: ["Akun","Audio & kamera","Privasi","Pengguna diblokir","Alamat email","Nama pengguna","Negara"],
  fa: ["حساب","صدا و دوربین","حریم خصوصی","کاربران مسدودشده","نشانی ایمیل","نام کاربری","کشور"],
  pl: ["Konto","Dźwięk i kamera","Prywatność","Zablokowani użytkownicy","Adres e-mail","Nazwa użytkownika","Kraj"],
  vi: ["Tài khoản","Âm thanh và camera","Quyền riêng tư","Người dùng đã chặn","Địa chỉ email","Tên người dùng","Quốc gia"]
};

const PASSWORD_CONTROL_KEYS = ["auth.showPassword", "auth.hidePassword"];
const passwordControlRows = {
  en: ["Show password", "Hide password"],
  ar: ["إظهار كلمة المرور", "إخفاء كلمة المرور"],
  fr: ["Afficher le mot de passe", "Masquer le mot de passe"],
  es: ["Mostrar contraseña", "Ocultar contraseña"],
  de: ["Passwort anzeigen", "Passwort ausblenden"],
  pt: ["Mostrar palavra-passe", "Ocultar palavra-passe"],
  it: ["Mostra password", "Nascondi password"],
  nl: ["Wachtwoord tonen", "Wachtwoord verbergen"],
  tr: ["Şifreyi göster", "Şifreyi gizle"],
  ru: ["Показать пароль", "Скрыть пароль"],
  "zh-CN": ["显示密码", "隐藏密码"],
  hi: ["पासवर्ड दिखाएँ", "पासवर्ड छिपाएँ"],
  ur: ["پاس ورڈ دکھائیں", "پاس ورڈ چھپائیں"],
  bn: ["পাসওয়ার্ড দেখান", "পাসওয়ার্ড লুকান"],
  ja: ["パスワードを表示", "パスワードを非表示"],
  ko: ["비밀번호 표시", "비밀번호 숨기기"],
  id: ["Tampilkan kata sandi", "Sembunyikan kata sandi"],
  fa: ["نمایش گذرواژه", "پنهان کردن گذرواژه"],
  pl: ["Pokaż hasło", "Ukryj hasło"],
  vi: ["Hiện mật khẩu", "Ẩn mật khẩu"]
};

const DASHBOARD_KEYS = ["home.greeting", "home.readyNext", "home.boardReady", "home.heroTitle", "home.heroBody"];
const dashboardRows = {
  en: ["Good afternoon", "Ready to make your next move?", "Your board is ready", "Every great game starts with a call.", "Match with a player near your rating, choose chat or call mode, and make the first move."],
  ar: ["مساء الخير", "جاهز لنقلتك التالية؟", "رقعتك جاهزة", "كل مباراة رائعة تبدأ باتصال.", "العب مع منافس قريب من تصنيفك واختر الدردشة أو المكالمة وابدأ أول نقلة."],
  fr: ["Bon après-midi", "Prêt pour votre prochain coup ?", "Votre échiquier est prêt", "Chaque grande partie commence par un appel.", "Affrontez un joueur proche de votre classement, choisissez le chat ou l’appel et jouez le premier coup."],
  es: ["Buenas tardes", "¿Listo para tu siguiente jugada?", "Tu tablero está listo", "Toda gran partida empieza con una llamada.", "Juega con alguien de tu nivel, elige chat o llamada y haz la primera jugada."],
  de: ["Guten Tag", "Bereit für deinen nächsten Zug?", "Dein Brett ist bereit", "Jede großartige Partie beginnt mit einem Anruf.", "Spiele gegen jemanden in deiner Wertungsnähe, wähle Chat oder Anruf und mache den ersten Zug."],
  pt: ["Boa tarde", "Pronto para a próxima jogada?", "O seu tabuleiro está pronto", "Cada grande partida começa com uma chamada.", "Jogue com alguém perto da sua classificação, escolha chat ou chamada e faça a primeira jogada."],
  it: ["Buon pomeriggio", "Pronto per la prossima mossa?", "La tua scacchiera è pronta", "Ogni grande partita inizia con una chiamata.", "Gioca con qualcuno vicino al tuo punteggio, scegli chat o chiamata e fai la prima mossa."],
  nl: ["Goedemiddag", "Klaar voor je volgende zet?", "Je bord staat klaar", "Elke geweldige partij begint met een gesprek.", "Speel tegen iemand rond je rating, kies chat of bellen en doe de eerste zet."],
  tr: ["İyi günler", "Sıradaki hamlene hazır mısın?", "Tahtan hazır", "Her harika oyun bir aramayla başlar.", "Puanına yakın bir oyuncuyla eşleş, sohbeti veya aramayı seç ve ilk hamleni yap."],
  ru: ["Добрый день", "Готовы к следующему ходу?", "Доска готова", "Каждая отличная партия начинается со звонка.", "Играйте с соперником близкого рейтинга, выберите чат или звонок и сделайте первый ход."],
  "zh-CN": ["下午好", "准备好下一步了吗？", "棋盘已准备好", "每一场精彩对局都从一次通话开始。", "匹配等级分相近的棋手，选择聊天或通话，然后走出第一步。"],
  hi: ["नमस्कार", "अपनी अगली चाल के लिए तैयार हैं?", "आपका बोर्ड तैयार है", "हर शानदार गेम एक कॉल से शुरू होता है।", "अपने आसपास की रेटिंग वाले खिलाड़ी से मिलें, चैट या कॉल चुनें और पहली चाल चलें।"],
  ur: ["دوپہر بخیر", "اپنی اگلی چال کے لیے تیار ہیں؟", "آپ کا بورڈ تیار ہے", "ہر بہترین کھیل ایک کال سے شروع ہوتا ہے۔", "اپنی ریٹنگ کے قریب کھلاڑی سے کھیلیں، چیٹ یا کال منتخب کریں اور پہلی چال چلیں۔"],
  bn: ["শুভ অপরাহ্ণ", "পরের চালের জন্য প্রস্তুত?", "আপনার বোর্ড প্রস্তুত", "প্রতিটি দারুণ খেলা একটি কল দিয়ে শুরু হয়।", "আপনার রেটিংয়ের কাছাকাছি খেলোয়াড়ের সঙ্গে মিলুন, চ্যাট বা কল বেছে নিয়ে প্রথম চাল দিন।"],
  ja: ["こんにちは", "次の一手の準備はできましたか？", "盤面の準備ができました", "素晴らしい対局は通話から始まります。", "近いレーティングの相手とマッチし、チャットか通話を選んで最初の一手を。"],
  ko: ["안녕하세요", "다음 수를 둘 준비가 되셨나요?", "보드가 준비되었습니다", "멋진 게임은 통화에서 시작됩니다.", "비슷한 레이팅의 상대를 만나 채팅이나 통화를 선택하고 첫 수를 두세요."],
  id: ["Selamat siang", "Siap untuk langkah berikutnya?", "Papanmu sudah siap", "Setiap permainan hebat dimulai dengan panggilan.", "Temui pemain dengan rating serupa, pilih chat atau panggilan, lalu buat langkah pertama."],
  fa: ["بعدازظهر بخیر", "برای حرکت بعدی آماده‌اید؟", "صفحه شما آماده است", "هر بازی عالی با یک تماس شروع می‌شود.", "با بازیکنی نزدیک به امتیازتان بازی کنید، گفتگو یا تماس را برگزینید و نخستین حرکت را انجام دهید."],
  pl: ["Dzień dobry", "Gotowy na następny ruch?", "Szachownica jest gotowa", "Każda świetna partia zaczyna się od rozmowy.", "Zagraj z osobą o podobnym rankingu, wybierz czat lub rozmowę i wykonaj pierwszy ruch."],
  vi: ["Chào buổi chiều", "Sẵn sàng cho nước tiếp theo?", "Bàn cờ đã sẵn sàng", "Mỗi ván đấu hay đều bắt đầu bằng một cuộc gọi.", "Ghép với người chơi gần mức xếp hạng, chọn chat hoặc gọi rồi đi nước đầu tiên."]
};

const FOCUSED_FLOW_KEYS = ["common.edit", "practice.unlimited", "practice.color", "practice.random", "practice.white", "practice.black", "practice.legal", "practice.undo", "practice.hints", "challenge.sent", "challenge.waiting", "challenge.cancel", "challenge.declined", "challenge.expired"];
const focusedFlowRows = {
  en: ["Edit", "Unlimited time", "Color", "Random", "Play White", "Play Black", "Show legal moves", "Allow undo", "Coach hints", "Challenge sent", "Waiting for {username} to accept…", "Cancel Challenge", "Your friend declined the challenge.", "Challenge expired."],
  ar: ["تعديل", "وقت غير محدود", "اللون", "عشوائي", "اللعب بالأبيض", "اللعب بالأسود", "إظهار النقلات القانونية", "السماح بالتراجع", "تلميحات المدرب", "تم إرسال التحدي", "بانتظار قبول {username}…", "إلغاء التحدي", "رفض صديقك التحدي.", "انتهت صلاحية التحدي."],
  fr: ["Modifier", "Temps illimité", "Couleur", "Aléatoire", "Jouer les Blancs", "Jouer les Noirs", "Afficher les coups légaux", "Autoriser l’annulation", "Conseils du coach", "Défi envoyé", "En attente de l’acceptation de {username}…", "Annuler le défi", "Votre ami a refusé le défi.", "Le défi a expiré."],
  es: ["Editar", "Tiempo ilimitado", "Color", "Aleatorio", "Jugar con blancas", "Jugar con negras", "Mostrar jugadas legales", "Permitir deshacer", "Pistas del entrenador", "Desafío enviado", "Esperando a que {username} acepte…", "Cancelar desafío", "Tu amigo rechazó el desafío.", "El desafío expiró."],
  de: ["Bearbeiten", "Unbegrenzte Zeit", "Farbe", "Zufällig", "Weiß spielen", "Schwarz spielen", "Legale Züge anzeigen", "Rückgängig erlauben", "Trainerhinweise", "Herausforderung gesendet", "Warten auf die Annahme von {username}…", "Herausforderung abbrechen", "Dein Freund hat abgelehnt.", "Die Herausforderung ist abgelaufen."],
  pt: ["Editar", "Tempo ilimitado", "Cor", "Aleatório", "Jogar de brancas", "Jogar de pretas", "Mostrar jogadas legais", "Permitir desfazer", "Dicas do treinador", "Desafio enviado", "À espera que {username} aceite…", "Cancelar desafio", "O seu amigo recusou o desafio.", "O desafio expirou."],
  it: ["Modifica", "Tempo illimitato", "Colore", "Casuale", "Gioca con il Bianco", "Gioca con il Nero", "Mostra mosse legali", "Consenti annulla", "Suggerimenti del coach", "Sfida inviata", "In attesa che {username} accetti…", "Annulla sfida", "Il tuo amico ha rifiutato la sfida.", "La sfida è scaduta."],
  nl: ["Bewerken", "Onbeperkte tijd", "Kleur", "Willekeurig", "Speel wit", "Speel zwart", "Legale zetten tonen", "Ongedaan maken toestaan", "Coachtips", "Uitdaging verzonden", "Wachten tot {username} accepteert…", "Uitdaging annuleren", "Je vriend heeft de uitdaging geweigerd.", "De uitdaging is verlopen."],
  tr: ["Düzenle", "Sınırsız süre", "Renk", "Rastgele", "Beyaz oyna", "Siyah oyna", "Yasal hamleleri göster", "Geri almaya izin ver", "Koç ipuçları", "Meydan okuma gönderildi", "{username} kabul etsin diye bekleniyor…", "Meydan okumayı iptal et", "Arkadaşın meydan okumayı reddetti.", "Meydan okumanın süresi doldu."],
  ru: ["Изменить", "Без ограничения времени", "Цвет", "Случайно", "Играть белыми", "Играть чёрными", "Показывать допустимые ходы", "Разрешить отмену", "Подсказки тренера", "Вызов отправлен", "Ожидание ответа от {username}…", "Отменить вызов", "Ваш друг отклонил вызов.", "Срок вызова истёк."],
  "zh-CN": ["编辑", "不限时", "颜色", "随机", "执白", "执黑", "显示合法着法", "允许悔棋", "教练提示", "挑战已发送", "正在等待 {username} 接受…", "取消挑战", "好友拒绝了挑战。", "挑战已过期。"],
  hi: ["संपादित करें", "असीमित समय", "रंग", "यादृच्छिक", "सफेद से खेलें", "काले से खेलें", "वैध चालें दिखाएँ", "चाल वापस लेने दें", "कोच संकेत", "चुनौती भेजी गई", "{username} के स्वीकार करने की प्रतीक्षा…", "चुनौती रद्द करें", "आपके मित्र ने चुनौती अस्वीकार की।", "चुनौती समाप्त हो गई।"],
  ur: ["ترمیم", "لامحدود وقت", "رنگ", "بے ترتیب", "سفید سے کھیلیں", "سیاہ سے کھیلیں", "قانونی چالیں دکھائیں", "واپسی کی اجازت", "کوچ کے اشارے", "چیلنج بھیج دیا گیا", "{username} کے قبول کرنے کا انتظار…", "چیلنج منسوخ کریں", "آپ کے دوست نے چیلنج مسترد کر دیا۔", "چیلنج کی مدت ختم ہو گئی۔"],
  bn: ["সম্পাদনা", "সীমাহীন সময়", "রং", "এলোমেলো", "সাদা নিয়ে খেলুন", "কালো নিয়ে খেলুন", "বৈধ চাল দেখান", "চাল ফেরত নেওয়া যাবে", "কোচের ইঙ্গিত", "চ্যালেঞ্জ পাঠানো হয়েছে", "{username}-এর গ্রহণের অপেক্ষা…", "চ্যালেঞ্জ বাতিল করুন", "আপনার বন্ধু চ্যালেঞ্জ প্রত্যাখ্যান করেছে।", "চ্যালেঞ্জের মেয়াদ শেষ।"],
  ja: ["編集", "時間無制限", "色", "ランダム", "白でプレイ", "黒でプレイ", "合法手を表示", "待ったを許可", "コーチのヒント", "挑戦を送信しました", "{username} の承認を待っています…", "挑戦をキャンセル", "フレンドが挑戦を拒否しました。", "挑戦の期限が切れました。"],
  ko: ["편집", "시간 제한 없음", "색상", "무작위", "백으로 플레이", "흑으로 플레이", "합법적인 수 표시", "무르기 허용", "코치 힌트", "도전을 보냈습니다", "{username}님의 수락을 기다리는 중…", "도전 취소", "친구가 도전을 거절했습니다.", "도전이 만료되었습니다."],
  id: ["Edit", "Waktu tak terbatas", "Warna", "Acak", "Main Putih", "Main Hitam", "Tampilkan langkah legal", "Izinkan batal langkah", "Petunjuk pelatih", "Tantangan dikirim", "Menunggu {username} menerima…", "Batalkan Tantangan", "Temanmu menolak tantangan.", "Tantangan kedaluwarsa."],
  fa: ["ویرایش", "زمان نامحدود", "رنگ", "تصادفی", "بازی با سفید", "بازی با سیاه", "نمایش حرکت‌های قانونی", "اجازه بازگشت حرکت", "راهنمای مربی", "چالش ارسال شد", "در انتظار پذیرش {username}…", "لغو چالش", "دوست شما چالش را رد کرد.", "مهلت چالش تمام شد."],
  pl: ["Edytuj", "Bez limitu czasu", "Kolor", "Losowo", "Graj białymi", "Graj czarnymi", "Pokaż legalne ruchy", "Zezwól na cofanie", "Wskazówki trenera", "Wyzwanie wysłane", "Oczekiwanie na akceptację gracza {username}…", "Anuluj wyzwanie", "Znajomy odrzucił wyzwanie.", "Wyzwanie wygasło."],
  vi: ["Chỉnh sửa", "Không giới hạn thời gian", "Màu quân", "Ngẫu nhiên", "Chơi Trắng", "Chơi Đen", "Hiện nước đi hợp lệ", "Cho phép hoàn tác", "Gợi ý huấn luyện", "Đã gửi thách đấu", "Đang chờ {username} chấp nhận…", "Hủy thách đấu", "Bạn của bạn đã từ chối thách đấu.", "Thách đấu đã hết hạn."]
};

const CHALLENGE_DETAIL_KEYS = ["challenge.minutes", "challenge.call", "challenge.chat", "challenge.rated", "challenge.casual", "common.online", "common.offline", "common.inGame"];
const challengeDetailRows = {
  en: ["minutes", "Call Mode", "Chat Only", "Rated", "Casual", "Online", "Offline", "In a game"],
  ar: ["دقائق", "وضع المكالمة", "الدردشة فقط", "مصنفة", "ودية", "متصل", "غير متصل", "في مباراة"],
  fr: ["minutes", "Mode appel", "Chat uniquement", "Classée", "Amicale", "En ligne", "Hors ligne", "En partie"],
  es: ["minutos", "Modo llamada", "Solo chat", "Clasificada", "Casual", "En línea", "Desconectado", "En una partida"],
  de: ["Minuten", "Anrufmodus", "Nur Chat", "Gewertet", "Locker", "Online", "Offline", "In einer Partie"],
  pt: ["minutos", "Modo de chamada", "Só chat", "Classificada", "Casual", "Online", "Offline", "Numa partida"],
  it: ["minuti", "Modalità chiamata", "Solo chat", "Classificata", "Amichevole", "Online", "Offline", "In partita"],
  nl: ["minuten", "Belmodus", "Alleen chat", "Gerangschikt", "Casual", "Online", "Offline", "In een partij"],
  tr: ["dakika", "Arama Modu", "Yalnızca Sohbet", "Dereceli", "Rahat", "Çevrimiçi", "Çevrimdışı", "Oyunda"],
  ru: ["минут", "Режим звонка", "Только чат", "Рейтинговая", "Обычная", "В сети", "Не в сети", "В партии"],
  "zh-CN": ["分钟", "通话模式", "仅聊天", "排位", "休闲", "在线", "离线", "对局中"],
  hi: ["मिनट", "कॉल मोड", "केवल चैट", "रेटेड", "कैज़ुअल", "ऑनलाइन", "ऑफ़लाइन", "गेम में"],
  ur: ["منٹ", "کال موڈ", "صرف چیٹ", "ریٹڈ", "عام", "آن لائن", "آف لائن", "کھیل میں"],
  bn: ["মিনিট", "কল মোড", "শুধু চ্যাট", "রেটেড", "সাধারণ", "অনলাইন", "অফলাইন", "খেলায়"],
  ja: ["分", "通話モード", "チャットのみ", "レーティング", "カジュアル", "オンライン", "オフライン", "対局中"],
  ko: ["분", "통화 모드", "채팅만", "랭크", "캐주얼", "온라인", "오프라인", "게임 중"],
  id: ["menit", "Mode Panggilan", "Chat Saja", "Berperingkat", "Santai", "Online", "Offline", "Sedang bermain"],
  fa: ["دقیقه", "حالت تماس", "فقط گفتگو", "امتیازی", "دوستانه", "آنلاین", "آفلاین", "در بازی"],
  pl: ["minut", "Tryb rozmowy", "Tylko czat", "Rankingowa", "Towarzyska", "Online", "Offline", "W partii"],
  vi: ["phút", "Chế độ gọi", "Chỉ chat", "Xếp hạng", "Thường", "Trực tuyến", "Ngoại tuyến", "Đang chơi"]
};

const CHALLENGE_FORM_KEYS = ["challenge.friend", "challenge.communication", "challenge.timeControl", "challenge.gameType", "challenge.myColor", "challenge.send", "challenge.customTime"];
const challengeFormRows = {
  en: ["Challenge Friend", "Communication", "Time control", "Game type", "My color", "Send Challenge", "Custom time"],
  ar: ["تحدي صديق", "التواصل", "التحكم بالوقت", "نوع المباراة", "لوني", "إرسال التحدي", "وقت مخصص"],
  fr: ["Défier un ami", "Communication", "Cadence", "Type de partie", "Ma couleur", "Envoyer le défi", "Temps personnalisé"],
  es: ["Desafiar a un amigo", "Comunicación", "Control de tiempo", "Tipo de partida", "Mi color", "Enviar desafío", "Tiempo personalizado"],
  de: ["Freund herausfordern", "Kommunikation", "Bedenkzeit", "Partietyp", "Meine Farbe", "Herausforderung senden", "Eigene Zeit"],
  pt: ["Desafiar amigo", "Comunicação", "Controlo de tempo", "Tipo de jogo", "A minha cor", "Enviar desafio", "Tempo personalizado"],
  it: ["Sfida un amico", "Comunicazione", "Tempo di gioco", "Tipo di partita", "Il mio colore", "Invia sfida", "Tempo personalizzato"],
  nl: ["Vriend uitdagen", "Communicatie", "Speeltempo", "Speltype", "Mijn kleur", "Uitdaging sturen", "Aangepaste tijd"],
  tr: ["Arkadaşına meydan oku", "İletişim", "Süre kontrolü", "Oyun türü", "Rengim", "Meydan okuma gönder", "Özel süre"],
  ru: ["Вызвать друга", "Связь", "Контроль времени", "Тип партии", "Мой цвет", "Отправить вызов", "Свое время"],
  "zh-CN": ["挑战好友", "交流方式", "时间控制", "对局类型", "我的颜色", "发送挑战", "自定义时间"],
  hi: ["मित्र को चुनौती दें", "संचार", "समय नियंत्रण", "गेम प्रकार", "मेरा रंग", "चुनौती भेजें", "कस्टम समय"],
  ur: ["دوست کو چیلنج کریں", "رابطہ", "وقت کا کنٹرول", "کھیل کی قسم", "میرا رنگ", "چیلنج بھیجیں", "مخصوص وقت"],
  bn: ["বন্ধুকে চ্যালেঞ্জ করুন", "যোগাযোগ", "সময় নিয়ন্ত্রণ", "খেলার ধরন", "আমার রং", "চ্যালেঞ্জ পাঠান", "কাস্টম সময়"],
  ja: ["フレンドに挑戦", "コミュニケーション", "持ち時間", "対局タイプ", "自分の色", "挑戦を送信", "カスタム時間"],
  ko: ["친구에게 도전", "소통 방식", "시간 설정", "게임 유형", "내 색상", "도전 보내기", "사용자 지정 시간"],
  id: ["Tantang Teman", "Komunikasi", "Kontrol waktu", "Jenis permainan", "Warna saya", "Kirim Tantangan", "Waktu khusus"],
  fa: ["دعوت دوست به بازی", "ارتباط", "کنترل زمان", "نوع بازی", "رنگ من", "ارسال چالش", "زمان سفارشی"],
  pl: ["Rzuć wyzwanie znajomemu", "Komunikacja", "Tempo gry", "Typ partii", "Mój kolor", "Wyślij wyzwanie", "Własny czas"],
  vi: ["Thách đấu bạn bè", "Liên lạc", "Thời gian", "Loại ván", "Màu quân của tôi", "Gửi thách đấu", "Thời gian tùy chỉnh"]
};

const SOCIAL_ALERT_KEYS = ["challenge.received", "challenge.view", "challenge.incoming", "friends.list", "friends.sent", "friends.waiting"];
const socialAlertRows = {
  en: ["{username} challenged you to a game", "View challenge", "Incoming challenges", "Friends list", "Sent requests", "Waiting"],
  ar: ["تحداك {username} في مباراة", "عرض التحدي", "التحديات الواردة", "قائمة الأصدقاء", "الطلبات المرسلة", "قيد الانتظار"],
  fr: ["{username} vous a défié dans une partie", "Voir le défi", "Défis reçus", "Liste d’amis", "Demandes envoyées", "En attente"],
  es: ["{username} te desafió a una partida", "Ver desafío", "Desafíos recibidos", "Lista de amigos", "Solicitudes enviadas", "En espera"],
  de: ["{username} hat dich zu einer Partie herausgefordert", "Herausforderung ansehen", "Eingehende Herausforderungen", "Freundesliste", "Gesendete Anfragen", "Warten"],
  pt: ["{username} desafiou-o para uma partida", "Ver desafio", "Desafios recebidos", "Lista de amigos", "Pedidos enviados", "A aguardar"],
  it: ["{username} ti ha sfidato a una partita", "Vedi sfida", "Sfide ricevute", "Lista amici", "Richieste inviate", "In attesa"],
  nl: ["{username} heeft je uitgedaagd voor een partij", "Uitdaging bekijken", "Ontvangen uitdagingen", "Vriendenlijst", "Verzonden verzoeken", "Wachten"],
  tr: ["{username} seni bir oyuna davet etti", "Meydan okumayı görüntüle", "Gelen meydan okumalar", "Arkadaş listesi", "Gönderilen istekler", "Bekleniyor"],
  ru: ["{username} вызвал вас на партию", "Посмотреть вызов", "Входящие вызовы", "Список друзей", "Отправленные запросы", "Ожидание"],
  "zh-CN": ["{username} 向你发起了对局挑战", "查看挑战", "收到的挑战", "好友列表", "已发送请求", "等待中"],
  hi: ["{username} ने आपको खेल की चुनौती दी", "चुनौती देखें", "आने वाली चुनौतियाँ", "मित्र सूची", "भेजे गए अनुरोध", "प्रतीक्षा में"],
  ur: ["{username} نے آپ کو کھیل کا چیلنج دیا", "چیلنج دیکھیں", "آنے والے چیلنجز", "دوستوں کی فہرست", "بھیجی گئی درخواستیں", "انتظار"],
  bn: ["{username} আপনাকে খেলায় চ্যালেঞ্জ করেছে", "চ্যালেঞ্জ দেখুন", "আসা চ্যালেঞ্জ", "বন্ধু তালিকা", "পাঠানো অনুরোধ", "অপেক্ষমাণ"],
  ja: ["{username} から対局に挑戦されました", "挑戦を表示", "受信した挑戦", "フレンド一覧", "送信済みリクエスト", "待機中"],
  ko: ["{username}님이 게임에 도전했습니다", "도전 보기", "받은 도전", "친구 목록", "보낸 요청", "대기 중"],
  id: ["{username} menantangmu bermain", "Lihat tantangan", "Tantangan masuk", "Daftar teman", "Permintaan terkirim", "Menunggu"],
  fa: ["{username} شما را به بازی دعوت کرد", "مشاهده چالش", "چالش‌های دریافتی", "فهرست دوستان", "درخواست‌های ارسال‌شده", "در انتظار"],
  pl: ["{username} rzucił ci wyzwanie", "Zobacz wyzwanie", "Otrzymane wyzwania", "Lista znajomych", "Wysłane prośby", "Oczekiwanie"],
  vi: ["{username} đã thách đấu bạn", "Xem thách đấu", "Thách đấu đến", "Danh sách bạn bè", "Yêu cầu đã gửi", "Đang chờ"]
};

const labels = {
  en: "English", ar: "العربية", fr: "Français", es: "Español", de: "Deutsch", pt: "Português", it: "Italiano", nl: "Nederlands", tr: "Türkçe", ru: "Русский",
  "zh-CN": "简体中文", hi: "हिन्दी", ur: "اردو", bn: "বাংলা", ja: "日本語", ko: "한국어", id: "Bahasa Indonesia", fa: "فارسی", pl: "Polski", vi: "Tiếng Việt"
};

const dictionaries = Object.fromEntries(Object.entries(rows).map(([locale, values]) => [locale, {
  ...Object.fromEntries(KEYS.map((key, index) => [key, values[index]]).filter(([, value]) => value)),
  ...Object.fromEntries(AUTH_KEYS.map((key, index) => [key, authRows[locale]?.[index]]).filter(([, value]) => value)),
  ...Object.fromEntries(UI_KEYS.map((key, index) => [key, uiRows[locale]?.[index]]).filter(([, value]) => value)),
  ...Object.fromEntries(EXTRA_KEYS.map((key, index) => [key, extraRows[locale]?.[index]]).filter(([, value]) => value)),
  ...Object.fromEntries(SETTINGS_KEYS.map((key, index) => [key, settingsRows[locale]?.[index]]).filter(([, value]) => value)),
  ...Object.fromEntries(PASSWORD_CONTROL_KEYS.map((key, index) => [key, passwordControlRows[locale]?.[index]]).filter(([, value]) => value)),
  ...Object.fromEntries(DASHBOARD_KEYS.map((key, index) => [key, dashboardRows[locale]?.[index]]).filter(([, value]) => value)),
  ...Object.fromEntries(FOCUSED_FLOW_KEYS.map((key, index) => [key, focusedFlowRows[locale]?.[index]]).filter(([, value]) => value)),
  ...Object.fromEntries(CHALLENGE_DETAIL_KEYS.map((key, index) => [key, challengeDetailRows[locale]?.[index]]).filter(([, value]) => value)),
  ...Object.fromEntries(CHALLENGE_FORM_KEYS.map((key, index) => [key, challengeFormRows[locale]?.[index]]).filter(([, value]) => value)),
  ...Object.fromEntries(SOCIAL_ALERT_KEYS.map((key, index) => [key, socialAlertRows[locale]?.[index]]).filter(([, value]) => value))
}]));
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

export function translate(locale, key, fallback = key, values = {}) {
  const normalized = normalizeLocale(locale);
  const message = dictionaries[normalized]?.[key] || dictionaries.en[key] || fallback;
  return String(message).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match);
}
