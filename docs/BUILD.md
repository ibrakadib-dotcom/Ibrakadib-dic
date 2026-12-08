<div dir="rtl">

# بناء ملفات التثبيت (‎.exe و‎.dmg)

## البناء المحلي

**يُبنى كل ملف على نظامه:** ملف ‎.exe على Windows، وملف ‎.dmg على macOS (لا يمكن بناء ‎.dmg ولا توقيعه خارج macOS).

</div>

```bash
npm install
npm run dist:win     # Windows → release/LexiconStudio-Setup-<version>.exe  (مثبّت NSIS بالعربية/الفرنسية/الإنجليزية)
npm run dist:mac     # macOS   → release/LexiconStudio-<version>-arm64.dmg و -x64.dmg
npm run dist:linux   # Linux   → AppImage (اختياري)
```

<div dir="rtl">

- يربط المثبّت امتداد ‎.lexproj بالتطبيق، فيُفتح المشروع بالنقر المزدوج.
- الأيقونة مصدرها `build/icon.png` بمقاس 1024×1024، ويولّد منها electron-builder أيقونتي ‎.ico و‎.icns.

## البناء التلقائي عبر GitHub Actions

يعمل الملف `.github/workflows/build.yml` عند كل دفع إلى `main` وعند كل وسم `v*`:

1. على Ubuntu: فحص الأنواع، ثم 206 اختبارات وحدة، ثم البناء، ثم 7 اختبارات شاملة تحت Xvfb.
2. على `windows-latest`: بناء ‎.exe.
3. على `macos-latest`: بناء ‎.dmg لمعالجات Apple Silicon وIntel. **(موقوف مؤقتًا** لأن أجهزة macOS على GitHub لم تكن متاحة. لإعادته، أزل علامة التعليق عن سطري macOS في `.github/workflows/build.yml`.)

تُنزَّل الملفات من صفحة التشغيل (Actions ← التشغيل ← Artifacts).

## إصدار نسخة جديدة

1. ارفع رقم الإصدار في `package.json` (مثلًا `1.3.0`).
2. ادفع وسمًا مطابقًا:

</div>

```bash
git tag v1.3.0
git push origin v1.3.0
```

<div dir="rtl">

3. تمرّ الاختبارات، ثم يُبنى ملف ‎.exe (و‎.dmg عند تفعيله)، ثم تُنشأ تلقائيًا صفحة **Release** على GitHub فيها ملفات التثبيت وملاحظات الإصدار. رابطها: `https://github.com/<المالك>/<المستودع>/releases`.

## التوقيع الرقمي (اختياري لكنه موصى به للتوزيع)

دون توقيع:
- يُظهر Windows تحذير SmartScreen، ويكتب «ناشر غير معروف».
- يرفض macOS فتح التطبيق إلا بالنقر بالزر الأيمن ثم «فتح».

مع التوقيع يظهر اسمك ناشرًا. لكن تحذير SmartScreen لا يختفي فورًا: يمنح Windows الثقة تدريجيًا مع كثرة التنزيلات، ولو كانت الشهادة من نوع EV.

**ملف ‎.pfx لم يعد خيارًا في الغالب.** منذ منتصف 2023 يُحفظ مفتاح التوقيع في جهاز أمان (USB) أو في خدمة سحابية. ومفتاح USB لا يمكن وصله بخوادم GitHub، لذلك يحتاج البناء التلقائي إلى **توقيع سحابي**.

### Windows: التوقيع تلقائي بحسب الأسرار المضافة

يختار السكربت `build/package-win.sh` طريقة التوقيع بحسب الأسرار الموجودة في المستودع، بهذا الترتيب:
1. Azure Trusted Signing
2. SSL.com eSigner
3. ملف شهادة تقليدي
4. SignPath

إن لم يوجد شيء منها يُبنى الملف دون توقيع كما هو الآن. وبعد التوقيع تفحص خطوة «Check the signature» صحة التوقيع، وتوقف البناء إن لم يكن صالحًا.

تضاف القيم من المستودع على GitHub: **Settings ← Secrets and variables ← Actions**.
- **Secrets:** للقيم السرية، مثل كلمات المرور والمفاتيح.
- **Variables:** للقيم غير السرية.

| الطريقة | Secrets | Variables |
|---|---|---|
| **SignPath** (مجاني للمشاريع المفتوحة عبر SignPath Foundation) | `SIGNPATH_API_TOKEN` | `SIGNPATH_ORGANIZATION_ID`، `SIGNPATH_PROJECT_SLUG`، `SIGNPATH_POLICY_SLUG` (الافتراضي `release-signing`) |
| **SSL.com eSigner** (شهادة OV أو EV من SSL.com مع التوقيع السحابي) | `ES_USERNAME`، `ES_PASSWORD`، `ES_CREDENTIAL_ID`، `ES_TOTP_SECRET` | اختياري: `CODESIGNTOOL_URL` إن تغيّر رابط تنزيل CodeSignTool |
| **Azure Trusted Signing** | `AZURE_TENANT_ID`، `AZURE_CLIENT_ID`، `AZURE_CLIENT_SECRET` | `AZURE_SIGN_ENDPOINT` (مثل `https://weu.codesigning.azure.net`)، `AZURE_SIGN_ACCOUNT`، `AZURE_SIGN_PROFILE`، `WIN_PUBLISHER_NAME` (يطابق الاسم في الشهادة) |
| **ملف شهادة** (‎.pfx قديم يمكن تصديره) | `CSC_LINK` (الملف بترميز base64)، `CSC_KEY_PASSWORD` | — |

ملاحظات:
- **SignPath:** يجب أولًا أن تقبل SignPath Foundation المشروع. ويحتاج المستودع إلى رخصة مفتوحة المصدر. بعد القبول اربط المستودع بـ SignPath، وأنشئ مشروعًا وسياسة توقيع، ثم انسخ أسماءهما إلى Variables. يُرفع ملف التثبيت إليهم، ويعود موقّعًا قبل أن يُرفق بالإصدار.
- **eSigner:** `ES_TOTP_SECRET` هو المفتاح السري للمصادقة الثنائية، الذي يظهر عند تفعيلها في حساب SSL.com. و`ES_CREDENTIAL_ID` تجده في لوحة eSigner.
- **Certum (SimplySign):** يحتاج إلى تطبيق على الهاتف وتسجيل دخول يدوي، فلا يناسب البناء التلقائي. وقّع به على جهازك، أو اختر طريقة أخرى.
- لا تكتب أي قيمة سرية في المحادثة ولا في ملفات المستودع.

للتجربة دون بناء: `DRY_RUN=1 bash build/package-win.sh` يطبع الطريقة المختارة.

### macOS

تحتاج حساب Apple Developer وشهادة «Developer ID Application». أضف الأسرار `CSC_LINK` و`CSC_KEY_PASSWORD` و`APPLE_ID` و`APPLE_APP_SPECIFIC_PASSWORD` و`APPLE_TEAM_ID`. ثم احذف `CSC_IDENTITY_AUTO_DISCOVERY: 'false'` من خطوة «Package (macOS)»، وأضف هذه الأسرار إلى قسم `env` فيها، وأضف `notarize: true` تحت `mac:` في `electron-builder.yml`.

## ملاحظة عن Linux

يمكن بناء نسخة Windows غير المثبَّتة (`win-unpacked`) على Linux، لكن خطوة NSIS تحتاج إلى Wine. لذلك نعتمد GitHub Actions لبناء ‎.exe.

</div>
