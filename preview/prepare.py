"""Emit only sanitized program assets to the preview server via a private pipe.
No hosting filesystem is extracted, mounted in PHP, or served over HTTP.
"""
import base64
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'tools'))
from build_mobile_update import ROOT, fix_index, js, replace_exact, replace_section
from build_tracking_update import add_tracking
from build_digylog_view import view_api, view_index
from build_digylog_routing import route_api, route_index, route_admin
from returns_suivie import patch_returns_api, patch_returns_page

KEY = 'paraveda-preview-only'


def sub_once(pattern, replacement, text):
    result, n = re.subn(pattern, replacement, text)
    if n != 1:
        raise ValueError('Unsupported input bundle: preview redaction failed')
    return result


def preview_index(text):
    text = route_index(view_index(add_tracking(fix_index(text))))
    text = sub_once(r'\bRd="[a-f0-9]+"', 'Rd="' + KEY + '"', text)
    text = replace_section(text, ',k4=[', ',ug=ee.createContext(null)', ',k4=[]')
    text = replace_section(text, ',vp=[', ',dg=ee.createContext(null)', ',vp=[]')
    text = replace_section(text, 'const b4=[', ',A4=[]', 'const b4=[],y4={}')
    text = replace_section(text, 'const s_=[[', ',l_=e=>', 'const s_=[],k2=[],D2=[]')
    # The bundled UI itself contains legacy sample spreadsheets (including
    # customer rows), independent of crm_data.json. Never ship/serve those rows.
    start, end = text.index(',wj={headers:['), text.index(',px={', text.index(',wj={headers:['))
    sheets = re.findall(r'(\w+)=\{headers:(\[[^\]]+\]),rows:', text[start:end])
    if len(sheets) != 10:
        raise ValueError('Unexpected sheet schema')
    text = text[:start] + ''.join(',' + k + '={headers:' + h + ',rows:[]}' for k,h in sheets) + text[end:]
    if re.search(r'''["'](?:0|\+?212)[567]\d{8}["']''', text):
        raise ValueError('Unexpected embedded phone data')
    text = replace_exact(text, '<meta name="pv-push-asset" content="push.js?v=106">', '')
    # The preview-only role switch goes through the actual React login method
    # and fixture credentials. No session forging or production login changes.
    accounts = json.loads((HERE / 'accounts.json').read_text())
    hook = '''const previewTried=ee.useRef(false);ee.useEffect(()=>{
      if(previewTried.current)return;previewTried.current=true;
      const who=new URLSearchParams(location.search).get('demo')==='agent'?1:0;
      const acct=ACCOUNTS[who]; if(u.currentUser?.username===acct.username)return;
      if(u.currentUser)u.logout(); u.login(acct.username,acct.password);
    },[]);'''.replace('ACCOUNTS', json.dumps(accounts, ensure_ascii=False))
    text = replace_exact(text, 'return s.jsx(ug.Provider,', hook + 'return s.jsx(ug.Provider,')
    return text


def main():
    # Positive allowlist: never add archive globs (logs, keys, customer JSON,
    # nested sites, backups and screenshots must stay outside the preview).
    with ZipFile(ROOT / 'public_html1.zip') as z:
        read = lambda name: z.read('public_html/' + name)
        api = sub_once(r"\$SECRET\s*=\s*'[^']*';", "$SECRET = '" + KEY + "';",
                       patch_returns_api(read('api.php')).decode())
        # Replace only the outbound HTTP transport in this isolated demo. The
        # private fixture file below exists solely inside the volatile WASM FS.
        # PHP-WASM does not supply the DOCUMENT_ROOT a web SAPI normally sets.
        api = replace_exact(api, "error_reporting(E_ALL);", "$_SERVER['DOCUMENT_ROOT'] = __DIR__;\nerror_reporting(E_ALL);")
        api = route_api(view_api(api), 'preview-owner-code-only')
        api = replace_section(api, 'function pv_route_http($method,$path,$token,$body=null) {', 'function pv_route_directory(',
                              (HERE / 'route-transport.php').read_text().removeprefix('<?php\n') + '\n')
        api = replace_section(api, 'function pv_view_get($path, $token) {', 'function pv_view_issue($response)', '''function pv_view_get($path, $token) {
  $routes = json_decode(file_get_contents(__DIR__ . '/.demo-carrier.json'), true);
  $r = $routes[$path] ?? array(404, null);
  return array($r[0], json_encode($r[1]), $r[2] ?? '');
}
''')
        api = replace_section(api, 'function pv_sv_get($path,$token,$until=null) {', 'function pv_sv_error(',
                              (HERE / 'suivie-transport.php').read_text().removeprefix('<?php\n') + '\n')
        assets = {name:read(name) for name in [
            'manifest.json','pv-icon-180.png','pv-icon-192.png','pv-icon-512.png',
            'pv-dark-pages.css','pv-dark-pages-sync.js','zxing-cpp-reader.min.js','zxing_reader.wasm'
        ]}
        for name in ['performance.html','retours.html','quick.html']:
            page = read(name)
            if name == 'retours.html':
                page = patch_returns_page(page)
            assets[name] = sub_once(r"\bTOKEN\s*=\s*'[\da-f]+'", "TOKEN='" + KEY + "'", page.decode()).encode()
        # Disable secret entry in the shared demonstration; the owner code and carrier are fictional.
        admin = route_admin(KEY).replace('<h1>','<p class="msg">معاينة فقط: الحساب والمفتاح تجريبيين. ما تدخل حتى سر حقيقي.</p><h1>')
        admin = replace_exact(admin, "$('jeton').disabled = j.envToken;", "$('owner').value='preview-owner-code-only';$('owner').readOnly=true;$('jeton').disabled=true;")
        admin = replace_exact(admin, 'inspected=d;', "inspected=d;$('recoveryOwner').value='preview-owner-code-only';$('recoveryOwner').readOnly=true;")
        # Demo: no upload, paste or real owner secret in this shared preview.
        admin = replace_exact(admin, '/* @fill-demo */', """file.dataset.demo=text.dataset.demo=owner.dataset.demo='1'; owner.value='preview-owner-code-only';
  const demo=document.createElement('button');demo.type='button';demo.textContent='فحص مثال تجريبي';
  $('fillFile').after(demo);demo.onclick=()=>{if(!working){text.value='Num;Tracking\\n1035;DEMO-FILL-1035';invalidate();scan.click();}};""")
        # Never invite a real customer export or owner code into this shared UI.
        demo_phones = json.dumps(json.loads((HERE / 'phone-example.json').read_text()))
        admin = replace_exact(admin, '/* @phone-demo */',
                              "demoSource=" + demo_phones + ";owner.value='preview-owner-code-only';scan.textContent='فحص المثال التجريبي';")
        admin = replace_exact(admin, 'id="phoneOwner" type="password"', 'id="phoneOwner" readonly type="password"')
        admin = replace_exact(admin, 'id="phoneFile" type="file"', 'id="phoneFile" disabled type="file"')
        admin = replace_exact(admin, '/* @suivie-demo */',
                              "owner.dataset.demo=key.dataset.demo=tracking.dataset.demo='1';owner.value='preview-owner-code-only';tracking.value='DEMO-1022';controls();")
        admin = replace_exact(admin, 'id="svOwner" type="password"','id="svOwner" readonly type="password"')
        admin = replace_exact(admin, 'id="svTracking" dir="ltr"','id="svTracking" readonly dir="ltr"')
        admin = replace_exact(admin, 'id="svKey" type="password"','id="svKey" disabled type="password"')
        # Its /demo filesystem is not the user's hosting path. Never give them
        # a plausible-looking cron command to copy out of the shared demo.
        admin = replace_exact(admin, "$('svCommand').value=j.command;",
                              "$('svCopy').hidden=true;$('svCommand').value='معاينة فقط · نسخ أمر Cron من موقعك الحقيقي';")
        assets['digylog-admin.html'] = admin.encode()
        assets['pv-cache-guard.js'] = js('pv-cache-guard.js').encode()
        assets['index.html'] = preview_index(read('index.html').decode()).encode()
    print(json.dumps({'api':api, 'assets':{name:base64.b64encode(data).decode('ascii') for name,data in assets.items()}}))


if __name__ == '__main__':
    main()
