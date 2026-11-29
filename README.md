# Paraveda CRM — سطاطي الطلبية من Digylog

**[تحميل التحديث الجاهز: Suivi Digylog](downloads/Paraveda-CRM-Suivi-Digylog.zip?raw=true)** — للنسخة اللي فيها إصلاح الهاتف وعمود Tracking. فكّ الضغط بـ7-Zip أو WinRAR بالكود اللي توصّلتي به فالخاص.

1. احتافظ فالحاسوب بنسخة من `api.php` و`index.html` الحاليين ديال المجلد الخدّام. رفع غير **`api.php` ومن بعد `index.html`** من التحديث لنفس المجلد. ما تبدّلش `pv-cache-guard.js`، `crm_data.json` ولا إعدادات Digylog، وما ترفعش الـZIP للموقع. للتراجع رجّع غير الملفين اللي حتافظتي بهم.
2. عاود حمّل الصفحة ودخل لـ **ADMIN → COMONDES**. كليكي على **رقم Tracking بالأزرق**: كيبان آخر سطاطي من Digylog، آخر مركز مذكور، وتاريخ المراحل اللي رجّعها الناقل. علامة النسخ والقلم بقاو مستقلّين. النافذة للقراءة فقط؛ لا كتبعث طلبية لا كتبدّل الحالة فـCRM. إلا فشل جلب السجل كتقولها بصراحة بلا ما تخمّن فين وصل الطرد.

**واش خاص API جديدة؟** لا: فالباكاب كاين مسار القراءة، ولكن `api.php` كان كيوقف حتى طلب قراءة السطاطي. فهاد التحديث غير `digylog_order_status` هو اللي مسموح من بين طلبات Digylog. الاختبار ديال المفتاح الحالي خاصّو يتدار من الهوست ديالك بكليك على طلبية برقم مسجّل. المعاينة كتستعمل أجوبة تجريبية فقط.

- **مفتاح ناقص:** تأكّد من إعداد `token` ديال حساب البائع فـ`digylog_cfg.json` المحمي فالهوست، أو من متغيّر PHP `DIGYLOG_API_TOKEN` (إلا كانت فيه قيمة كياخد الأولوية). ما تحطش المفتاح فالواجهة، فـGit ولا فالشات.
- **Digylog 401/403:** راجع مفتاح API وصلاحية قراءة الطلبيات ديال الحساب. **404:** راجع الرقم والحساب، ماشي دليل على أن المفتاح سالا. **429:** تسنّى وعاود جرّب. إلا الرسالة كتقول `cURL`، طلب من الهوست يفعّل إضافة PHP cURL واتصال HTTPS الصادر نحو Digylog.
- **أمان:** الباكاب الأصلي تشارك فمستودع عمومي وكان فيه إعدادات حقيقية. لغِ وبدّل أي مفاتيح أو جلسات Digylog ما زالوا نفسهم، قيّد الوصول للـCRM، وجدّد أسرار الربط المتأثرة فالملفات المتطابقة ديال الهوست. ما ترجعش المفاتيح من الباكاب. التحديث ما فيه حتى ملف إعداد ديال الناقل.

### الإصلاح السابق: Tracking فبلاصة Boutique (بلا سطاطي Digylog)

**[تحميل تحديث Tracking الجاهز للرفع](downloads/Paraveda-CRM-Tracking.zip?raw=true)** — هاد التحديث للي ركّب إصلاح التليفون. فيه **`index.html` بوحدو**.

1. فكّ الضغط بـ7-Zip أو WinRAR بالكود اللي توصّلتي به فالخاص. احتافظ بنسخة من `index.html` الحالي خارج المجلد العمومي.
2. عوّض غير `index.html` فالمجلد اللي فيه `api.php` ديال الـCRM الخدّام، ومن بعد عاود حمّل الصفحة. خلّي `pv-cache-guard.js` وباقي الملفات كيف ما هما؛ ما ترفع لا ZIP لا باكاب.

فـ **ADMIN → COMONDES**، بين **Suivie** و**UPSEL**، كيبان رقم التتبع المسجّل فالطلبية بالأزرق. كليكي عليه للنسخ، أو على القلم للتعديل. إلا ما كاينش رقم كتبان «Tracking» بالرمادي. البحث والفلتر ديال العمود كيستعملو رقم التتبع؛ ما كاين لا جلب من شركة الشحن لا تغيير أوتوماتيكي للحالة. `CMD Annuler`، `Waiting CMD` والتصدير بقاو كيف ما كانو. للتراجع رجّع غير `index.html` اللي حتافظتي به.

### الإصلاح السابق: الطلبيات فالتليفون (بلا تحديث Tracking)

**[تحميل الإصلاح السابق ديال التليفون](downloads/Paraveda-CRM-FINAL.zip?raw=true)** — فيه `index.html` المصحّح و`pv-cache-guard.js` فقط. فكّ الضغط بـ7-Zip أو WinRAR باستعمال كود فكّ الضغط اللي تسلّمتي فالخاص، وتبع خطوات الرفع لتحت. ما محتاجش `START.html`. هاد التحديث للـCRM اللي فـ `public_html/` الخارجي؛ ماشي تركيب جديد وماشي استرجاع باكاب.

**[أداة بديلة لتصحيح نسخة محلية](downloads/paraveda-mobile-fix.zip?raw=true)**: هاد التحميل فيه `START.html` و`pv-cache-guard.js` فقط، ما فيه لا نسخة الواجهة ديال الزبون لا إعدادات الربط ديالو. فكّو فالحاسوب، حلّ `START.html`، اختار نسخة `index.html` الحالية من الهوست، ومن بعد اضغط «حمّل index.html المصلّح». الأداة كتخدم **بلا إنترنت** وما كتبدّلش الأصل. إلا كانت النسخة مختلفة كترفضها بدل ما تخرّج ملف ناقص.

### تركيب إصلاح التليفون لأول مرة

1. احتافظ بنسخة خاصة من `index.html` و`pv-cache-guard.js` الحاليين خارج المجلد العمومي. تأكد أن التعديلات المعلّقة فالأجهزة تسجلات قبل ما تسد الصفحات.
2. ارفع غير `index.html` المصلّح و`pv-cache-guard.js` اللي جا معاه (ما ترفعش `START.html`) للبلاصة اللي فيها `api.php` اللي خدام من الحاسوب. مثلاً `public_html/`، **ماشي** `public_html/public_html/`. عوّض الملفين فقط. لا داعي لتغيير PHP ولا الصلاحيات ولا `crm_data.json` ولا `../crm-paraveda-data/` ولا الـjournal ولا المفاتيح.
3. حلّ **نفس رابط HTTPS ديال الهوست الجديد** فمتصفح التليفون، ماشي اختصار قديم كيشير للدومين القديم. عاود تحميل الصفحة. إلا كان CDN كيكاشي الواجهة، حدّث كاش `index.html` و`pv-cache-guard.js` عند الهوست؛ **ما تمسحش بيانات الموقع فالتليفون**. دخل بنفس الحساب وقارن نفس الفترة. إلا بقى فلتر «اليوم» مختار، اضغط «عرض جميع الفترات» أو «الكل». الوكيلة كتبقى كتشوف غير طلبيات الصفحة ديالها.

إلا تعذّر التحميل غتبان رسالة وزر **«عاود المحاولة»** بلا ما يتهيّأ CRM خاوي. `HTTP 404`: راجع واش الملفين حدا `api.php` فالمجلد الصحيح. `HTTP 403`: راجع توافق نسخة الواجهة مع إعدادات الـAPI فالهوست وتمرير `X-Sync-Token`؛ **ما تشاركش القيمة ديالو**. «الجواب ناقص» أو «ما فيهش نسخة CRM كاملة»: راجع سجل أخطاء PHP وملف الداتا اللي كيقراه `api.php` فالهوست الجديد. ما تستعملش `import.php` وما تعوّضش ملف الداتا غير باش تجرّب. للتراجع رجّع غير جوج ملفات الواجهة من النسخة اللي حتافظتي بها.

**خصوصية:** `public_html1.zip` هو الباكاب الأصلي ما تبدّلش. فيه بيانات زبناء وملفات إعدادات ومفاتيح؛ ما تنشروش وما تحطّوش كـZIP متاح للتحميل فالموقع. إلا سبق تشارك للعموم، خاص تبديل الأسرار المتأثرة. التحديث ما كينقل حتى ملف ديال البيانات أو الباكابات؛ بحال الواجهة الأصلية مازال كيستعمل إعدادات الربط المضمّنة ديالها.

### شنو تصلح وكيفاش تختبر

- قبل، `Promise.race` كان كيفتح React من بعد 2.5 ثواني حتى إلا ما وصلش جواب الـAPI. الـproviders كانوا كيسجلو القيم الأولية كتغييرات معلّقة، والمزامنة كتفوت المفاتيح المعلّقة. الهاتف الجديد يقدر يبقى بلائحة خاوية؛ الحاسوب اللي عندو كاش أو شبكة أسرع ما كيبانش فيه نفس العارض.
- دابا البداية كتسنى جواب صحيح فيه اليوزرز والطلبيات. إعادة المحاولة، الرجوع للتطبيق والتحديث الدوري كيستعملو نفس الطلب. `ETag` كيتقبل غير من بعد ما يتقرا ويتطبّق الجواب. التعديلات المعلّقة كتبقى محمية، و`304` ما كيعوّضش أول تحميل. إلا تقطعات الشبكة وكان كاش سابق فيه داتا، المستخدم يقدر يختار يفتحو.
- جهاز جديد كيبدا بـ«الكل»، ماشي «اليوم» اللي كيخبي الطلبات التاريخية. الجهاز اللي اختار فترة كيبقى محتافظ بها. كروت الوكيلة فالتليفون كتتعرض 25 فالصفحة، والبحث باقي فكل نتائجها.

### المعاينة المباشرة (ماشي الهوست الحقيقي)

المعاينة كتبيّن نفس الواجهة، مع `api.php` شغّال بـPHP 8.3 فذاكرة معزولة. كتبدأ بـ36 طلبية مصطنعة للأدمين، منها 28 ديال الوكيلة التجريبية. من الفوق تقدر تبدّل الحساب، تصغّر العرض، ولا تختار «اتصال بطيء» باش تجرّب الجلب من بعد 3.5 ثواني. التغييرات غير فالمعاينة، **ما تدخل حتى معلومات حقيقية**. ما كاين لا ربط بالهوست ولا إشعارات حقيقية. فالخروج تقدر ترجع بالحسابات التجريبية `demo-admin` أو `demo-agent` وكلمة المرور التجريبية `preview-only`.

```sh
npm ci --prefix preview
npm test --prefix preview   # isolated PHP read / 304 / edit smoke test
npm start --prefix preview
```

هاد السيرفر كيعرض غير لائحة محدّدة ديال ملفات الواجهة، ما كيعرضش مجلد المشروع ولا الباكاب ولا ملف البيانات. ما تستعملش static server فوق جذر المشروع.

### Rebuild / regression tests (development only)

The original repository contains a hosting ZIP, not a frontend source tree. `tools/build_mobile_update.py` reads **only the outer app HTML** and applies checked edits to the bundled module, using the readable code in `mobile-fix/`. It creates an overlay containing only `index.html` and `pv-cache-guard.js`; it never extracts or writes CRM state. If the live HTML has deployment-specific settings, pass `--index /private/path/to/live-index.html` to build from that copy. Unknown code anchors fail the build rather than patching the wrong bundle.

`tools/build_tracking_update.py` applies a second checked edit to that mobile-fixed HTML and emits **only `index.html`**. Alternatively pass `--index /private/path/to/mobile-fixed-index.html` to keep per-site settings. It does not rewrite the mobile installer or the earlier release. All deployment ZIPs are private builds: encrypt the uploadable files before any public distribution, and keep the extraction code out of Git.

`tools/build_digylog_view.py` builds on that exact Tracking release plus the **outer** PHP API. For a site with custom settings use `--index /private/path/to/tracking-index.html --api /private/path/to/api.php` (the CRM sync keys must match). The upstream transport uses the official Seller API base already in `api.php`: `GET /order/{tracking}/infos` and `GET /historics?trackings={tracking}`. It needs the seller API key on the host, not a browser dashboard session or a client-supplied bearer. The action requires the normal CRM header and a unique saved, non-deleted, non-draft order/tracking match. It returns only status, dates and hubs, not the raw carrier response, customer contact details or product refs. No heartbeat, batch job, webhook or write action is enabled. Only an on-host request can establish that the live key is valid. The preview replaces **only** the carrier transport with local fixture responses in the isolated PHP filesystem.

```sh
python3 tools/build_digylog_view.py        # private index.html + api.php; never publish it unencrypted
python3 tools/build_tracking_update.py     # private local Tracking overlay; never publish it
python3 tools/build_mobile_update.py       # private local mobile-only overlay; never publish it
python3 tools/build_public_download.py    # reproducible public offline installer
npm ci --prefix tests
# Install a test browser if needed, or set CHROMIUM_PATH to an existing Chromium executable.
./tests/node_modules/.bin/playwright-core install chromium
npm test --prefix tests
```

Tests run the distributed frontend in Chromium at a synthetic HTTPS host/subpath, with all network calls intercepted and fictitious users/orders. They exercise a slow multi-MB cold load, login and editing, mobile admin and agent visibility, historical/saved periods, a genuinely empty store, API/JSON/304 recovery, limited phone storage, offline outbox replay and desktop rendering. They verify Tracking placement, both filter menus, search, copy, add/edit/cancel on mobile, and that the separate cancelled view still shows Boutique. They also run the original mobile installer from disk with networking disabled and compare its output byte-for-byte with a fresh mobile-only build. No production endpoint, customer data, or host access is needed.
