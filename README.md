# Paraveda CRM — ربط الوكيلات بمتاجر Digylog

### عندك ملف Excel من «Extraire» ديال Digylog؟ بلا نسخ ولصق

**[تحميل أداة تحضير الملف](downloads/Digylog-Excel-vers-CRM.zip?raw=true)** — ماشي تحديث للموقع. فكّ ZIP وحلّ `Ouvrir-Tracking.html` فالمتصفح ديالك. اختار ملف Digylog الأصلي من **Téléchargements**، ومن بعد ضغط **«نزّل Tracking-CRM.csv»**. الملف الأصلي كيبقى فالجهاز، بلا أسماء ولا تليفونات فالـCSV وبلا كود المالك فهاد الأداة.

رجع لصفحة **استرجاع Tracking** اللي خدامة عندك. إلا كنتي لصقتي شي جدول، ضغط **«حيّد اللائحة»** باش تحيد غير اللصق. فـ**Choisir un fichier** اختار `Tracking-CRM.csv` كيفما هبط. شوف **«جاهزة»** أو ضغط **«فحص بلا حفظ»** إلا ما بدا الفحص بوحدو. عدد السطور فـExcel ماشي عدد المطابقات فالـCRM؛ الحفظ خطوة أخرى.

### v3.4.1 — عمّر Tracking بلا ملف، أو استعمل CSV كيفما هو

**[تحميل Tracking Express](downloads/Paraveda-CRM-Tracking-Express-v3.4.1.zip?raw=true)**. خذ نسخة احتياطية خاصة. فكّ ZIP بنفس الكود ورفع **`api.php` و`digylog-admin.html`** فنفس المجلد فوق v3.4. ما تبدّل لا `index.html` لا ملفات الداتا، وما خاصش تعاود التفعيل.

- **بلا ملف:** فـ`digylog-admin.html?tracking=1`، من نفس المتصفح اللي داخل فيه للأدمين، دخل كود المالك فموقعك واضغط **«عمّر Tracking بلا ملف»**. ضغطة وحدة كتفحص جميع الوصولات المؤكدة وكتحفظ المطابقات فالخانات الخاوية. النتيجة كتقول شحال تحفّظ وشحال بقى بلا مصدر. لا إرسال ولا تعديل لـSuivie.
- **عندك `commandes-filtrees.csv`؟** هادا هو الاسم اللي كيعطيه الـCRM لتصدير السطور المحددة. ما تحلّوش فـExcel وما تبدّل حتى عنوان. فتح **«عندي لائحة فيها أرقام Tracking»** واختارو: كيتفحص بوحدو إلا كان الكود مدخول. إلا كانت فيه أرقام مسجّلة من قبل، كيتحقّق من `id` الداخلي **ونفس الطلبية**، ماشي `idCmd` اللي ممكن يتعاود. راجع العدد وكليكي **«حفظ المطابقات فقط»**. اختيار الملف بوحدو ما كيكتب والو.
- **اللي خاوي حتى فالتصدير وبلا وصل، ما عندناش الرقم ديالو.** خذ التصدير الأصلي من نفس حساب Digylog لجميع الحالات والفترات فيه مرجع البائع وTracking فنفس السطر، واختارو بنفس الطريقة. تقدر تنزّل غير Num ديال اللي بقاو بلا مصدر وتطلب لائحتهم من دعم الناقل. ما خاص لا كلمات السر لا ملف الزبناء فالشات.

### v3.4 — استرجاع Tracking للطلبيات القديمة بلا إعادة الإرسال

**[تحميل أداة استرجاع Tracking بالجملة](downloads/Paraveda-CRM-Reprise-Tracking-v3.4.zip?raw=true)**. للتركيب اللي فيه API ديال v3.3 والواجهة v3.3.2. احتافظ بنسخة خاصة من الكود والداتا ديال الهوست قبل أي تعديل جماعي. فكّ ZIP **بنفس الكود** ورفع غير **`api.php` ثم `digylog-admin.html`** فنفس المجلد. خَلّي `index.html` الخدّام، الداتا، الوصولات وإعدادات Digylog كيف ما هما. ما خاص لا Jeton جديد لا إعادة تفعيل.

1. من نفس المتصفح اللي داخل فيه للأدمين، حلّ **`digylog-admin.html?tracking=1`** فمجلد الـCRM (أو رابط «استرجاع Tracking للطلبيات القديمة» فصفحة Digylog). دخل كود المالك **فموقعك فقط** واضغط **«فحص بلا حفظ»**. أول فحص يقدر يكون بلا ملف: كيقرا الوصولات المحلية المؤكّدة اللي فيها الربط بين Num والرقم. ما كيتصلش بالناقل وما كينشئ حتى طلبية.
2. للي بقا **بلا مصدر**، خذ من نفس حساب Digylog **لائحة/تصدير الطلبيات ديال هاد الـCRM** بجميع الحالات والفترات والمتاجر المعنية، فيها **Num الأصلي + Tracking فنفس السطر**. إلا ما توفرش التصدير فحسابك، استعمل **«نزّل Num اللي بلا مصدر (.txt)»** من نتائج الفحص وطلب من المسؤول على الحساب أو دعم الناقل يرجّع لك Num وTracking فنفس السطر. الملف النصّي فيه غير المراجع، بلا أسماء ولا هواتف. الـAPI الموثّقة اللي مستعملة هنا كتقرا السطاطي برقم Tracking معروف؛ ما غاديش نخمّنو رقم من التليفون أو نقلبو بجلسة البائع. طلبية ما تسجّلاتش عند الناقل أصلاً ما عندهاش رقم باش نسترجعوه.
3. اختار **CSV/TSV الأصلي** (فاصلة، `;` أو tab)، أو لصق العمودين **بالعناوين**، وعاود الفحص. الترتيب ما كيهمش؛ الأعمدة الأخرى كيبقاو فالمتصفح. `Store`/`Boutique` إلا كاين كيتقارن مع المتجر المعروف. ما تستعملش عمود ID القصير، اسم الزبون أو التليفون بلاصة Num. ما ترتّبش عمود بوحدو، وما تفتحش وتعاود تحفظ CSV فبرنامج كيقرّب Num ديال 16 رقم. إلا كان Num مبدّل أو بصيغة `1.79E+15`، طلب الأصل كنص. الحد للفحص 10 000 سطر و8 MiB ديال الملف؛ هادشي ماشي حد ديال سطور الـCRM اللي كتراجعها الأداة.
4. راجع **جاهزة / مسجّلة / بلا مصدر / للمراجعة**، علّم على التأكيد واضغط **«حفظ المطابقات فقط»**. كيكتب غير Tracking للخانات الخاوية ديال طلبيات منشورة عندها مطابقة وحيدة؛ المتعارض، المكرر، المحذوف والمسودة ما كيتبدلوش. ما كتبدل لا الحالة لا Suivie لا المتجر. ملي ترجع لـCOMONDES كيبان الرقم فنفس السطر مع المزامنة. إلا تبدلات المطابقة أو سالا وقتها، عاود الفحص. ما تعاودش تصيفط شي طلبية ولا تمسح بيانات الجهاز.

### v3.3.2 — غير رقم Tracking فـ ADMIN → COMONDES

**[تحميل تحديث Tracking بوحدو](downloads/Paraveda-CRM-Tracking-Seul-v3.3.2.zip?raw=true)**. للـCRM اللي فيه v3.3 أو v3.3.1. فكّ ZIP بنفس الكود، احتافظ بنسخة من `index.html` الحالي فالحاسوب ورفع **غير `index.html`** فالمجلد ديال الـCRM. عاود تحميل الصفحة منين تتأكّد أن التعديلات ديالك تحفّظو. إصلاح فتح الـCRM ديال v3.3.1 داخل فهاد الملف؛ ما خاصّكش تركّب جوج تحديثات. خلّي `api.php`، إعدادات Digylog وبيانات المتصفح كيف ما هما.

فخانة **Tracking** كيبان غير رقم التتبّع المسجّل فنفس الطلبية؛ إلا ما كاينش رقم، كتبقى خاوية. ملي كيتسجّل الرقم من Digylog وكتوصل المزامنة، كيبان تلقائياً فنفس السطر. حيدنا `Num` وتنبيه «ما تعاودش الإرسال» ونص «Tracking» من الخانات الخاوية. الضغط على الرقم للتتبّع، النسخ والتعديل بقاو خدامين. هاد التغيير ديال العرض ما كيولّد حتى رقم، وما كيعاودش إرسال الطلبية.

### إصلاح فتح CRM من بعد v3.3 — `index.html` فقط

**[تحميل إصلاح الشاشة «ما قدرناش نقراو نسخة هاد الجهاز» v3.3.1](downloads/Paraveda-CRM-Ouverture-v3.3.1.zip?raw=true)**. هاد التصحيح خاص باللي ركّب v3.3. احتافظ بنسخة خاصة من واجهتك الحالية، فكّ ZIP بنفس الكود ورفع غير **`index.html`** بلاصة ديال v3.3. ما تبدّل لا `api.php` لا `digylog-admin.html` لا ملفات البيانات. عاود حمّل نفس رابط الـCRM؛ **بلا مسح بيانات المتصفح وبلا إعادة تفعيل Digylog**. أي تبويب آخر فيه تعديل ما تأكدش، خلّيه حتى تتأكد أنه وصل للسيرفر.

- فـv3.3، تعذّر فتح قاعدة الجهاز، اختلاف بسيط بين جوج كاشات، أو حتى منع قناة الإشعار بين التبويبات كان كيوقف الواجهة **قبل أول طلب للسيرفر**. الرسالة القديمة بوحدها ما كتحدّدش أشمن واحد وقع، وما كتدلش على ضياع الطلبيات.
- دابا إلا كان الاختلاف فنسخ الكاش بلا تعديلات معلّقة، كيحتافظ بالأصل فالجهاز وكيحلّ الـCRM العادي من النسخة اللي تأكّدات من السيرفر. إلا جهة وحدة عندها تعديل واضح ومعلّق كيتستعمل الطابور ديالها، ماشي السطر القديم. منع قناة التبويبات ما كيحبسش الدخول والتعديل.
- غير إلا ما أمكنش نقراو الطابور بأمان أو بانو جوج تعديلات متعارضين، كيبان **دخول للقراءة فقط** للطلبيات المحفوظة فالسيرفر بنفس حساب الـCRM. ما كيتخلاطو لا النسخ لا الصلاحيات، وما كيتصيفط والو من هاد الشاشة. ملي يرجع التخزين خدام، اضغط «عاود فتح CRM العادي». إلا بقا المشكل، يكفي كود **تشخيص** اللي باين، بلا بيانات الزبون. تقدر تخدم من متصفح آخر دابا؛ ما تعاودش تدخل طلبية معلّقة.

### v3.3 — جوج طلبيات مؤكّدين وذاكرة الهاتف عامرة

**[تحميل إصلاح مزامنة الطابور وتخزين الهاتف v3.3](downloads/Paraveda-CRM-Synchro-Mobile-v3.3.zip?raw=true)** · ترقية وحدة للنسخة ديال هاد الـCRM (v3 / v3.1 / v3.2). ما كتحتاج لا ZIP آخر لا Jeton جديد.

1. **قبل إعادة تحميل الهاتف:** إلا كان التبويب القديم كينبّه أن التخزين عامر، خلّيه مفتوح ومتّصل. تأكّد من آخر تعديل فـCRM من جهاز آخر قبل ما تسدّو؛ التحديث ما يقدرش يسترجع تعديل كان غير فذاكرة تبويب قديم تسدّ. **ما تمسحش بيانات الموقع.**
2. احتافظ بنسخة خاصة من الكود الحالي خارج مجلد الويب. فكّ ZIP بنفس الكود السابق؛ رفع **`api.php`، `digylog-admin.html`، ثم `index.html`** فالمجلد ديال الـCRM الخدّام. ما تبدّل حتى JSON ولا ملفات الربط والوصولات المخفية. إلا كان الكود فالهوست مخصّص من بعد النسخة السابقة، ما تعوّضوش بنسخة مختلفة. إلا كان الربط مفعّل، **خليه كيف ما هو**.
3. فـ**ADMIN → COMONDES**، الطلبية المنشورة الواجدة اللي ما كانتش فيها محاولة كتتسجّل تلقائياً فمتجر الوكيلة. نجاح Meryam = `Num` ديال نفس السطر عندو Tracking فـ`Slim-Bio-MR → Commandes non envoyées`، و`Expédier vers` كتدخل فـSuivie الخاوية. **الزر البرتقالي `Expédier vers (2)` ماشي إرسال لـDigylog**. ما تديرش طلبية جديدة وما تعاودش تأكّدها باش تجرّب.
4. إلا بقى Tracking خاوي، تقدر تراجع **آخر نتائج المزامنة** فصفحة Digylog. الخانة الخاوية ماشي سبب باش تعاود تصيفط الطلبية. فالتحديث v3.3.2 ما بقا كيبان لا Num لا شرح ديال الحالة فهاد العمود.
5. النسخة الكبيرة والتعديلات المعلّقة كيتحفظو فـ**IndexedDB** بدل الاعتماد على مساحة `localStorage`. «محفوظ فالهاتف · فانتظار تأكيد السيرفر» ماشي تأكيد السيرفر ولا Digylog. إلا منع المتصفح حتى التخزين البديل، كيبقى التحذير: خلّي الصفحة مفتوحة ومتّصلة حتى تتأكد من التعديل. هادشي كيحمي بيانات الصفحة اللي قدر المتصفح يفتحها؛ ما كيحوّلش الموقع لتطبيق كيحمّل HTML بلا إنترنت.

### تحديث v3.2 — إلا بقات طلبية فـ«خاص التحقق»

**[تحميل معالجة Digylog v3.2 للـCRM اللي فيه v3 أو v3.1](downloads/Paraveda-CRM-Digylog-Reprise-v3.2.zip?raw=true)** — فيه غير `api.php` و`digylog-admin.html`، وفيه حتى إصلاح **Suivie = Expédier vers**. احتافظ بنسخة خاصة من الملفين الخدّامين فالحاسوب، فكّ ZIP بنفس الكود، ورفع **`api.php` ثم `digylog-admin.html`** فمجلد الـCRM. خلّي `index.html`، الداتا، إعدادات الربط والملفات المخفية بلا تغيير. ما خاصّك لا تبدّل Jeton لا تضغط «فعّل» من جديد. هاد النسخة الجاهزة للـv3 الأصلية بلا تعديلات خاصة فالكود.

- **التلقائي خدام + خاص التحقق** ماشي تناقض: الربط شاعل، ولكن نتيجة *هاد Num* ما تأكّداتش. بلا Tracking موثوق ما كنكتبوش Suivie وما كنعيدوش الإرسال تلقائياً. تحديث اللائحة أو إعادة التفعيل ما كيحرّروش هاد السطر.
- **الأول:** فـDigylog قلّب بـ**Num الكامل** ديال سطر «آخر نتائج المزامنة» (ماشي `1` ديال عمود ID)، فالحساب والمتجر الصحيحين وبلا فلاتر الحالة أو التاريخ. إلا لقيتي نفس الطلبية، سجّل Tracking ديالها فالسطر الأصلي فالـCRM. **ما تعاودش إرسالها**. إلا البحث ما حسمش أو ما عندكش صلاحية تشوف كل الحالات، ما تأكّدش الغياب.
- **غير إلا تأكّدتي أنها ما كايناش:** صحّح أي معلومة تجريبية فنفس السطر. فـCRM → Digylog v3.2 → **تفاصيل التحقق** غادي يبان السبب اللي محفوظ، وHTTP إلا كان معروف. الفحص كيقرا سجل CRM، ماشي بحث مباشر عند الناقل. للطلبية المؤهلة، أكّد أنك تحققت من الغياب، كتب نفس Num وكود التفعيل *فموقعك فقط*، واضغط **محاولة واحدة لهاد الطلبية فقط**. من بعد تصحيح البيانات خاص فحص جديد. ما كيتبدل لا Num لا المتجر، ما كاين لا بون إرسال لا إعادة إرسال جماعية. ما كيتحيد حتى وصل. إلا الهوية/الحساب/الوصل ما تأكدوش أو سبق تستعملات هاد المحاولة، المعالجة كتبقى مسدودة.
- **للطلبات المقبلة:** رقم التليفون المغربي بعد تحويل `+212` خاصو يكون 10 أرقام ويبدا بـ05/06/07/08. بحال `01…` كيتسنى التصحيح محلياً **قبل أي محاولة**، ومنين تكمّل الطلبية كتتسجّل تلقائياً. هاد الفحص ما كيعنيش عرفنا علاش Digylog ما أكّدش شي محاولة قديمة. الأجوبة فيها أخطاء معلنة أو Num/Tracking ناقصين كيتفرّقو فالصفحة الجديدة بلا عرض بيانات الزبون أو جواب الناقل الخام.

### تحديث Suivie للّي عندو مزامنة v3 خدامة

**[تحميل تحديث Suivie v3.1 — غير api.php](downloads/Paraveda-CRM-Suivie-Digylog-v3.1.zip?raw=true)**

من بعد التركيب، ملي Digylog كيرجّع Tracking مطابق للطلبية، كيتسجّل الرقم وكيتختار **`Expédier vers`** فـ**Suivie** فنفس السطر إذا كانت الخانة خاوية أو فيها شرطة. هادي علامة فالـCRM فقط: الطلبية كتبقى `Confirmé` وفـDigylog كتبقى فـ**Commandes non envoyées**؛ طبع التيكيت كيبقى بحال قبل. التحديث ما كيدير لا إرسال للناقل لا BL. ما كيعوّضش حالة بحال `Livrée` أو `Retour`، وما كيبدّلش الطلبيات اللي كان عندها Tracking من قبل ولا Tracking دخلتيه بيدك.

1. إلا كنت مركّب v3 اللي لتحت بلا تغييرات فالكود، احتافظ بنسخة من `api.php` الخدّام فالحاسوب. فكّ ZIP **بنفس الكود السابق** ورفع غير **`api.php`** فمجلّد الـCRM بلاصة النسخة القديمة. ما ترفعش ZIP وما تبدّلش الواجهة ولا ملفات الداتا والإعدادات والملفات المخفية. إلا عدّلتي `api.php` ديال v3 بنفسك، ما تعوّضوش بنسخة جاهزة: طبّق تعديل `pv_route_finish` على نسختك محلياً.
2. **لا Jeton جديد لا إعادة تفعيل.** شوف أول طلبية كتنجح مزامنتها من بعد التحديث: فـ**ADMIN → COMONDES** غادي تلقى Tracking و`Expédier vers` بجوج فنفس السطر. ما تعاودش إرسال طلبية قديمة باش تجرّب.

### تركيب مزامنة Digylog v3 لأول مرة أو الترقية من v2

**[تحميل Digylog v3: مزامنة الطلبيات المؤكدة الحالية والجديدة](downloads/Paraveda-CRM-Synchro-Digylog-v3.zip?raw=true)** · كيحتافظ بإصلاح الهاتف وعمود Tracking وقراءة السطاطي. هادي ملفات تحديث، ماشي باكاب ديال الداتا.

| الوكيلة | المتجر بالضبط فـDigylog |
|---|---|
| Nadia | `Inove-shop-ND` |
| Somia (الحساب `somiya` فالهوست ديالك) | `Inove-shop-SM` |
| Hafida | `agent-10` |
| Hajar | `Slim-Bio-HJ` |
| Meryam | `Slim-Bio-MR` |

إلا بانت ليك «ما قدرش يكتب خارج public_html» فالنسخة السابقة، هاد التصليح ما كيحتاجش داك المجلد. ما خاصّك لا تبدّل إعدادات الهوست لا تدير `777`. كود ZIP والتفعيل هو نفسه ديال إصدار الربط السابق.

1. فكّ ZIP فالحاسوب بـ7-Zip أو WinRAR بالكود الخاص. احتافظ بنسخة خاصة من الملفات الحالية خارج المجلد العمومي. رفع **`api.php` و`digylog-admin.html` ومن بعد `index.html`** فالمجلد الخدّام ديال CRM. **ما ترفعش ZIP، ما تعوّضش `crm_data.json` ولا `digylog_cfg.json`، وما تمسحش بيانات التليفون.**
2. دخل من رابط HTTPS ديال CRM بحساب الأدمين، وكليكي على **Digylog**. خاص يبان `Paraveda / Digylog v3` فالفوق. الصفحة كتقرا الوكيلات من اليوزرز ولائحة البنات ديال هاد الهوست، ماشي من لائحة قديمة. إلا بان «الربط واجد · الاسم ما باينش دابا فالـCRM»، المتجر موجود فالإعدادات ولكن هاد الشي **ما كيخلقش حساب**: راجع اسم الوكيلة فالحساب الحالي. أي وكيلة أخرى بلا ربط صريح ما كنخمّنوش ليها المتجر.
3. دخل **كود التفعيل** (نفس كود ZIP). إلا كان Jeton API الصحيح محفوظ خلّي الخانة خاوية. إلا ما كاينش، فـDigylog → **Configuration de l’API** اختار التطبيق المخصص لهاد الربط، شوف **Permissions** (قراءة المتاجر والشبكات وإنشاء الطلبيات)، ثم **Copier le jeton** ولصقو فالـCRM ديالك فقط. ما كيحتاج لا Webhook لا Régénérer le jeton. اسم التطبيق بوحدو ما كيبينش الصلاحيات. `DIGYLOG_API_TOKEN` إلا كان مضبوط عندو الأولوية.
4. الصفحة كتبيّن عدد الطلبيات الواجدة. **«فحص بلا تفعيل»** كيتحقق من الحساب والربط بلا إنشاء طلبية. **«فعّل مزامنة الحالية والجديدة»** موافقة مرة واحدة على طلبيات الـCRM كامل، ماشي غير المرئية فالجدول. حتى إلا كانت v2 مفعّلة، رفع الملفات بوحدو ما كيبدأش الإرسال. عاودو تحميل الـCRM فالهواتف باش يحملو الواجهة الجديدة؛ ما خاص تبدّل حتى طلبية قديمة باش تتلقط.
5. الشرط: طلبية منشورة `Confirmé`، متجر الوكيلة مربوط، و**Nom & Prénom، Téléphone صحيح، Ville، Adresse، Produit، Quantité صحيحة وموجبة، Prix موجب وORIGIN LEAD**. الطلبية الكاملة كتتسجّل فـ**Commandes non envoyées**؛ الناقصة كتسنى حتى كتتسجّل آخر معلومة. كيرجع Tracking لنفس السطر، بلا BL وبلا إرسال للناقل. التذاكر كتطبعوهم نتوما من Digylog.

**التكرار:** `Num` هو المعرّف الداخلي الفريد ديال الطلبية، ماشي عمود `ID` اللي يقدر يكون `1` فعدة سطور. المسودّات والمحذوفات والطلبيات اللي عندها Tracking أو أثر شحن ما كيتصيفطوش. إلا سبق سجلتي طلبية يدوياً فـDigylog **برقم مختلف**، حفظ Tracking فالـCRM قبل التفعيل. فـ«آخر نتائج المزامنة» إلا بانت «خاص التحقق» قارن نفس Num فالمتجر، ما تعاودش تصيفط على العمياني.

الملفات الجاهزة مبنية على نفس نسخة CRM ديال التصليح السابق. إلا تبدلات إعدادات المزامنة أو الكود فـ`api.php` أو `index.html` من بعد، **ما ترجعش إعدادات قديمة**: خاص بناء التحديث محلياً من الزوج الخدّام المتطابق (`--index` و`--api`)، بلا مشاركة أسراره.

**قبل التفعيل:** خاص CRM يكون محدود للفريق (HTTPS وحماية الوصول من الهوست). مفتاح المزامنة المشترك فالواجهة ماشي حماية كافية لموقع عمومي. بدّل مفاتيح الباكاب القديم اللي تشارك للعموم، وما تعطينا حتى توكن أو معلومات الزبناء. الفحص على هوستك هو اللي كيأكّد صلاحيات مفتاحك الحقيقي. التراجع: وقّف التلقائي من الصفحة، ثم رجّع غير الملفات الثلاثة الأصلية. هادشي ما كيمسح لا طلبيات CRM لا شي طلبية سبق تسجلات فـDigylog.

### الإصلاح السابق: سطاطي الطلبية من Digylog (قراءة فقط)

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

`tools/build_digylog_routing.py` layers the opt-in confirmation sender on the click-status release. It takes an optional **matched click-status** `--index` and `--api` pair. The private output contains exactly three code files. The random owner code lives in an ignored `.zip.owner` file or an external `--owner-code-file`; only its verifier and a domain-separated HMAC-derived deployment encryption key go into PHP, never the admin HTML. Retain the same strong owner code for rebuilds of an active installation (a different key cannot decrypt existing state). Encrypt the distributed ZIP with that code. Do not publish the unencrypted build, owner file, raw deployment settings or backups.

**v3.4.1 express reconciliation.** The installed grid's `yd(La, "commandes-filtrees")` writes object keys, including lowercase `id` and display `idCmd`, not a carrier `Num` header. Detect the native schema (not the filename); accept only an already recorded code paired with the internal text ID and a hash of the same live order's identity fields. Over-precision native IDs, conflicts, newer explicit clears, nonmatches, deleted/draft rows and ambiguous headers cannot be filled. Treat native empty cells as absence, not as a claim against a confirmed receipt. For seller CSV/TSV retain exact merchant references; no fallback to an arbitrary `ID`, phone or position. Only the owner’s no-file **save** button runs preview and signed apply consecutively; selecting a file can preview only, and a separate save consumes that plan. No new transport, secrets, data dump, directory search or change to the orders grid.

**v3.4 historical Tracking.** The dedicated admin view (`?tracking=1`) doesn't mount the settings pump. Its same-origin, owner + live-admin only `api.php?tracking-fill=1` operations run before any legacy price migration. Scan all CRM rows, decrypt existing exact-Num receipts locally, optionally project just the original seller export's two columns (+ store) in the browser. Match IDs as text, not `idCmd`, phone, row position or approximate numbers. Ambiguous claims in *either direction*, even from nonmatching/draft/deleted rows, cannot supply a code. Preview returns pairs, disposition and source; no raw carrier/CRM customer records. Explicit Apply re-reads/re-plans under the worker and CRM locks, checking a 15-minute deployment/admin/source/target-bound HMAC. Write only blank tracking fields and their sync timestamps, with the normal backup, mirror and journal; no routing, status or receipt change, no dispatch or carrier lookup. The published v3.3.2 grid stays byte-identical. A missing receipt/export pair means **unknown**, not authorization to resend.

**v3.3.1 startup hotfix (one-file overlay).** The retry-only screen in v3.3 could precede *any* CRM request. The grid now distinguishes an unavailable optional `BroadcastChannel`, a demonstrably empty IndexedDB, divergent clean caches, a single identifiable pending order source and unresolved work. It does not treat a missing best-effort sentinel as proof that an unreadable DB has no edits. Before replacing conflicting order caches it durably holds the original order strings in `kv` under two bounded, immutable `@pv-device/order-copies/v1/` slots; they aren't app keys, are never merged/replayed, and never leave the device. If this hold fails, neither original is replaced. Do not clear either store or auto-repost from a held copy. When the ledger cannot be read/selected, a separate live-login, GET-only, role-filtered, paged orders view runs **instead of** push and the writing CRM modules. It never trusts a cached login or silently mounts with starter data. The API and owner settings page remain byte-for-byte v3.3. Browser tests cover the startup failure modes, login/edit/write ACK, exact single-source replay, ambiguous queues, denied storage and recovery in the same browser profile.

**v3.3 field regression.** With 2,233 synthetic live orders, 900 tombstones and a primary + mirror, the previous compiled API could commit both confirmations, exhaust a 64 MiB PHP limit before ACK, and leave both queued. Drop old decoded snapshots before the next locked read; release merge/queue buffers before invoking the worker. No raised hosting limit, skipped lock, ledger reset or changed carrier contract. Even on CGI without response detachment, an ordinary two-row save gets a bounded second tick. A GET carries only the public routing version/epoch/hold in the orders envelope as well as headers, covered by the ETag: stripping custom headers no longer silently disables the open-CRM worker. The diagnostic labels added in v3.3 are no longer rendered in v3.3.2; worker consent, hold and backoff still apply. These are offline reproductions, not evidence about a particular production Num.

`tools/build_device_update.py` upgrades **only the latest routing overlay**. It awaits the directory-scoped IndexedDB cache before starting any sync code, reads the legacy PK1 order format, and migrates pending markers, payloads and row digests together. It removes native copies only after a transaction commits, without purging other data. An in-flight ACK cannot clear a newer pending edit. Keep the historical mobile installer/ZIPs unchanged. Browser regressions fill the real native quota, recover two edits through offline reopen/replay of a lost ACK, and abort an IndexedDB transaction to check that the warning and old outbox survive. The separate PHP scale test verifies both exact Nums, one unsent create each, writeback and replay at the 64 MiB limit.

The **v3.1 Suivie download** contains only `api.php` for the unmodified v3 installation. At the verified Tracking writeback, it saves `livraison = 'Expédier vers'` and its field timestamp on the same locked row. Existing progress, historical Tracking and manual entries are not backfilled. This is not a carrier status transition. The HTML, activation scope, owner key, config and receipt format are unchanged.

- **Activation:** the existing CRM header and active admin selection are needed to view settings; the independent owner code is required for test, enable and pause. Enabling verifies the exact shops (`GET /stores`) and network (`GET /networks`) using the effective Seller API Jeton, not a seller browser session. No new directory or external write permission is required. With pre-existing private v1 configuration the original state/lock/receipts remain authoritative, even on a failed write (no failover resend). Otherwise the backend keeps sealed `.pv-digylog-config.php` and per-reference `.pv-digylog-num-*.php` receipts next to `api.php`, or in the CRM's already-existing writable `../crm-paraveda-data` if the application directory is read-only. A permanent `.pv-digylog-worker.lock` pins the store; incompatible/conflicting stores or missing history fail closed. No shared `/tmp`, changes to host permissions, or edits to legacy JSON. Both final and temporary local payloads use a PHP empty-404 guard **plus** AES-256-GCM (or Sodium XChaCha20-Poly1305) with random nonces and filename-bound authentication; never write a plaintext fallback. Atomic rename and exclusive receipt creation are required, just as persistence requires writable files. Back up these **hidden** state/lock files (or the v1 private directory if already used), the matching private API build and the current CRM data together, and pause before a move/rollback. Never remove receipts to retry a parcel.
- **Eligibility (v3):** verified owner activation must explicitly authorize `all-ready-v3`; old enabled configs/clients cannot silently authorize historical sends. The dry check reports counts for the proposed routes without writing state or creating parcels. Activation reconciles the full saved orders key, irrespective of UI filters or dates. Authenticated CRM saves and server-minted quick/Storeep inserts use the same PHP decision as the worker. `originLead` is a required CRM field (not an undocumented carrier parameter). Missing fields, drafts, unmapped agents and in-progress text input are not sent. Numeric `id`, not `idCmd`, is the carrier `num`; duplicate IDs and evidence of a prior uncertain attempt go to review. A rejected foreign/stale interactive save is not converted into an authorized send by a later background scan. The team's pre-existing shared-key CRM trust model is not a public-site RBAC system.
- **Delivery:** a separate worker lock serializes work. Re-read the CRM, stage eligible rows and exclusively reserve one Num under its CRM lock; unlock **before** the only `POST /orders` (`mode=1`, `status=0`, `checkDuplicate=1`). Verify the exact returned Num/Tracking, the current row and its shipping details before writeback. No `/orders/send`, ticket/BL creation, store fallback, guessed tracking or blind retries of an ambiguous POST. Duplicate protection covers the *same* Num; it cannot identify unrelated/manual external references. Keep v1/v2 ledgers and receipts. Ordinary saves start work immediately. Verified activation also drains a bounded batch even on a restricted PHP host, finishing the HTTP response early when supported. The settings page and open CRM automatically drain the remainder. Account authorization failures stop subsequent creates pending owner verification; transport/429/5xx cool down before processing *other* rows.
- **Exceptional recovery (v3.2, never an automatic retry):** use the team admin's read-only per-Num inspection. The integration has no verified Seller API search by external Num; it does not query undocumented dashboards or infer absence from a blank CRM cell. A separate owner-authorized operation requires the explicit all-status absence check, typed matching Num, current revision and a proof bound to the inspected fields/event. Re-read under the worker and CRM locks, require a unique still-eligible order, same active store/account/network, matching review receipt, no hold/carrier evidence, and at least two minutes since the attempt. Pre-v3.2 receipts need the unchanged settings revision; new receipts also bind the credential fingerprint, network and store. Queue recovery against the *existing* receipt, atomically retain its original result and spend one recovery **before** network I/O. Never unlink/reset a receipt. An interruption, duplicate or uncertain result cannot spin into further POSTs. Normal creates and exceptional recoveries both use the same guarded `status=0` path and verified field writeback. Old raw carrier responses were not stored and cannot be reconstructed; new reasons and HTTP codes do not include raw response text.
- **Fully unattended / no visits:** PHP does not run indefinitely on an idle web host. To guarantee processing large or interrupted queues while **all** browsers are closed and there are **no** incoming CRM requests, schedule `php /absolute/path/to/api.php --digylog-work /absolute/document/root` once per minute in the hosting control panel, if needed. The final argument is the real web document root (important for finding a v1 ledger if CRM is in a subdirectory). Use the site's PHP user/config; no token in the URL or command. Only CLI can enter this bounded loop, and only **after** owner activation. No legacy cron/sender/webhook is enabled. Pausing does not undo parcels already created.

```sh
python3 tools/build_digylog_routing.py     # private three-file overlay + private owner code; never publish either plaintext
python3 tools/build_digylog_view.py        # private index.html + api.php; never publish it unencrypted
python3 tools/build_tracking_update.py     # private local Tracking overlay; never publish it
python3 tools/build_mobile_update.py       # private local mobile-only overlay; never publish it
python3 tools/build_public_download.py    # reproducible public offline installer
npm ci --prefix tests
# Install a test browser if needed, or set CHROMIUM_PATH to an existing Chromium executable.
./tests/node_modules/.bin/playwright-core install chromium
npm test --prefix tests
```

Tests run the distributed frontend in Chromium at a synthetic HTTPS host/subpath, with all network calls intercepted and fictitious users/orders. They exercise a slow multi-MB cold load, login and editing, mobile admin and agent visibility, historical/saved periods, a genuinely empty store, API/JSON/304 recovery, limited phone storage, offline outbox replay and desktop rendering. They verify Tracking placement, both filter menus, search, copy, add/edit/cancel on mobile, and that the separate cancelled view still shows Boutique. They also run the original mobile installer from disk with networking disabled and compare its output byte-for-byte with a fresh mobile-only build. For routing, install both `preview/` and `tests/` dependencies. The PHP suite checks exact routing for all five agents, roster/tombstones, verified activation, rejection without fallback, epoch changes, idempotency, ambiguous carrier replies and receipt recovery. A real settings-form Chromium/PHP test verifies eighteen already-confirmed orders across five shops without opening or editing any row, then late address entry, ORIGIN LEAD completion, replay, draft publication and the returned Tracking dialog. PHP tests cover every required field, duplicate references, account-level holds and the actual unattended CLI entry point. The preview and restricted-host tests run PHP with `open_basedir` denying the document-root parent. Tests also exercise authenticated sealing, HTTP denial, the real `somiya` spelling, v1 receipt preservation and new confirmed intake. Transport contract tests use offline cURL doubles. No production endpoint, customer data, or host access is needed.
