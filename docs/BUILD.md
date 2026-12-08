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

1. على Ubuntu: فحص الأنواع، ثم 200 اختبار وحدة، ثم البناء، ثم 7 اختبارات شاملة تحت Xvfb.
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
- يُظهر Windows تحذير SmartScreen.
- يرفض macOS فتح التطبيق إلا بالنقر بالزر الأيمن ثم «فتح».

| النظام | ما تحتاجه | أسرار GitHub |
|---|---|---|
| Windows | شهادة توقيع كود (‎.pfx) | `CSC_LINK` (الملف بترميز base64) و`CSC_KEY_PASSWORD` |
| macOS | حساب Apple Developer وشهادة «Developer ID Application» | `CSC_LINK` و`CSC_KEY_PASSWORD` و`APPLE_ID` و`APPLE_APP_SPECIFIC_PASSWORD` و`APPLE_TEAM_ID` |

بعد إضافة الأسرار، احذف السطر `CSC_IDENTITY_AUTO_DISCOVERY: 'false'` من ملف workflow، وأضف هذه الأسرار إلى قسم `env` في خطوة Package. في macOS أضف كذلك `notarize: true` تحت `mac:` في `electron-builder.yml`.

## ملاحظة عن Linux

يمكن بناء نسخة Windows غير المثبَّتة (`win-unpacked`) على Linux، لكن خطوة NSIS تحتاج إلى Wine. لذلك نعتمد GitHub Actions لبناء ‎.exe.

</div>
