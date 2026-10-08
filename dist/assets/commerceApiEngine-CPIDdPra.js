const p="habino_commerce_api_keys_v1",m="habino_commerce_webhooks_v1",f="habino_commerce_webhook_logs_v1",h="habino_commerce_plugins_v1",y=[{id:"key-live-01",name:"کلید وب‌سرویس ووکامرس فروشگاه اصلی",key:"hbn_live_9f8c2e1b4a7d6e5c8b2a1f0d3e4b5a6c",environment:"live",scopes:["invoices.read","invoices.write","inventory.read","inventory.sync"],createdAt:"1403/06/10",lastUsedAt:"1403/06/15 11:20",status:"active",rateLimitPerMin:1200,totalCalls:14820,allowedIps:["185.143.232.10","185.143.232.11"],tenantId:"tenant_farid_default"},{id:"key-test-02",name:"کلید محیط تستی اپلیکیشن موبایل انبارداری",key:"hbn_test_3b7a1c9e4d5f6a8b0c2e4f6a8b0c2e4f",environment:"test",scopes:["inventory.read","inventory.sync","tenders.read"],createdAt:"1403/06/12",lastUsedAt:"1403/06/15 09:45",status:"active",rateLimitPerMin:300,totalCalls:840,tenantId:"tenant_farid_default"}],g=[{id:"wh-001",url:"https://myshop.com/wp-json/habino-sync/v1/webhook",description:"همگام‌سازی سفارشات و صدور فاکتور متمرکز ووکامرس",subscribedEvents:["invoice.created","invoice.paid","inventory.low_stock"],secretKey:"whsec_e4b8a2c1d0f3e6a9c7b5d1f8e2a4c6b8",status:"active",createdAt:"1403/06/10",lastDeliveryStatus:"success",totalDeliveries:342,failureCount:0},{id:"wh-002",url:"https://erp.tehrani-tech.ir/api/sync/habino",description:"ارسال تغییرات موجودی به سرور انبار و حسابداری سپیدار",subscribedEvents:["inventory.updated","tender.awarded"],secretKey:"whsec_9a1b3c5d7e9f2a4c6e8b0d2f4a6c8e0b",status:"active",createdAt:"1403/06/12",lastDeliveryStatus:"success",totalDeliveries:98,failureCount:1}],b=[{id:"log-101",subscriptionId:"wh-001",endpointUrl:"https://myshop.com/wp-json/habino-sync/v1/webhook",event:"invoice.created",timestamp:"1403/06/15 11:20:15",statusCode:200,latencyMs:74,signature:"sha256=9b7c2a1e0f3d5c8b2a1f0d3e4b5a6c7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c",payload:{event:"invoice.created",invoiceNumber:"INV-1403-902",tenantId:"tenant_farid_default",customer:"شرکت مهندسی داده‌ورزی رایان",totalAmount:185e6,currency:"IRT",itemsCount:3,createdAt:"1403/06/15"},status:"success"},{id:"log-102",subscriptionId:"wh-001",endpointUrl:"https://myshop.com/wp-json/habino-sync/v1/webhook",event:"inventory.low_stock",timestamp:"1403/06/15 10:45:02",statusCode:200,latencyMs:82,signature:"sha256=1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b",payload:{event:"inventory.low_stock",itemCode:"PRD-884",itemName:"روتر صنعتی سیسکو سری ۲۹۰۰",currentStock:2,minThreshold:5,tenantId:"tenant_farid_default"},status:"success"},{id:"log-103",subscriptionId:"wh-002",endpointUrl:"https://erp.tehrani-tech.ir/api/sync/habino",event:"tender.awarded",timestamp:"1403/06/14 16:30:10",statusCode:200,latencyMs:96,signature:"sha256=4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a",payload:{event:"tender.awarded",tenderId:"TND-1403-08",tenderTitle:"توسعه زیرساخت فیبر نوری شهرک صنعتی",awardedToTenantId:"did:habino:tenant:8c4b2a1e",finalContractAmount:85e7,cryptographicProof:"0x7f2e1a9b..."},status:"success"}],_=[{id:"plugin-gold",title:"افزونه صنف طلا، جواهر و نقره (مظنه و مالیات بر اجرت)",guildCategory:"gold_jewelry",guildNamePersian:"طلا، جواهر، نقره و سکه",version:"2.4.0",author:"هابینو لبز - کمیته استاندارد طلا",description:"محاسبه خودکار وزن عیار ۱۸ و ۲۴، کسر و محاسبه ۷٪ سود قانونی و محاسبه مالیات بر ارزش افزوده منحصراً بر روی اجرت و سود طبق قانون مالیات پایانه‌های فروشگاهی.",iconName:"Coins",installed:!0,active:!0,systemPlugin:!0,jsonbSchema:[{fieldKey:"goldWeightGrams",labelPersian:"وزن کل طلا (گرم)",type:"number",required:!0,defaultValue:10,unit:"گرم",tooltip:"دقت توزین ترازو تا صدم گرم"},{fieldKey:"caratType",labelPersian:"عیار طلا",type:"select",options:["عیار ۱۸ (۷۵۰)","عیار ۲۴ (شمش)","طلای متفرقه"],required:!0,defaultValue:"عیار ۱۸ (۷۵۰)"},{fieldKey:"makingFeePercent",labelPersian:"درصد اجرت ساخت (روی هر گرم)",type:"number",required:!0,defaultValue:14,unit:"درصد",tooltip:"اجرت طراحی و قلم‌زنی"},{fieldKey:"goldLivePricePerGram",labelPersian:"مظنه لحظه‌ای هر گرم طلای ۱۸ (تومان)",type:"number",required:!0,defaultValue:435e4,unit:"تومان"}],calculationFormulaDescription:"اصل طلا معاف از مالیات است. مالیات ۱۰٪ صرفاً از حاصل‌جمع (اجرت ساخت + ۷٪ سود مجاز اتحادیه) اخذ می‌گردد.",sampleCalculation:(e,r)=>{const o=Number(r.goldWeightGrams||10),a=Number(r.goldLivePricePerGram||435e4),t=Number(r.makingFeePercent||14),n=o*a,i=n*t/100,s=(n+i)*7/100,c=(i+s)*10/100,d=n+i+s+c;return{adjustedAmount:Math.round(d),taxAmount:Math.round(c),deductions:0,notes:[`ارزش خام طلا (${o} گرم): ${n.toLocaleString("fa-IR")} تومان (معاف از مالیات)`,`اجرت ساخت (${t}٪): ${i.toLocaleString("fa-IR")} تومان`,`سود قانونی اتحادیه (۷٪): ${s.toLocaleString("fa-IR")} تومان`,`مالیات ارزش افزوده ۱۰٪ اجرت و سود: ${c.toLocaleString("fa-IR")} تومان`]}}},{id:"plugin-construction",title:"افزونه پیمانکاری و عمران (کسورات ماده ۳۸ و حسن انجام کار)",guildCategory:"civil_contracting",guildNamePersian:"پیمانکاران ساختمانی، تأسیساتی و عمرانی",version:"3.1.0",author:"دپارتمان مهندسی هابینو",description:"محاسبه خودکار کسر ۵٪ سپرده حسن انجام کار کارفرما، ۵٪ علی‌الحساب بیمه تأمین اجتماعی (ماده ۳۸)، ضرایب بالاسری و تعدیل فهرست‌بها در صورت‌وضعیت‌ها.",iconName:"Hammer",installed:!0,active:!0,systemPlugin:!0,jsonbSchema:[{fieldKey:"overheadFactor",labelPersian:"ضریب بالاسری و منطقه‌ای پیمان",type:"number",required:!0,defaultValue:1.3,tooltip:"ضریب ۱.۳۰ جهت هزینه‌های اداری و بالاسری پروژه"},{fieldKey:"deductInsurance38",labelPersian:"اعمال کسر ۵٪ ماده ۳۸ بیمه تأمین اجتماعی",type:"boolean",required:!0,defaultValue:!0},{fieldKey:"deductGoodPerformance",labelPersian:"اعمال کسر ۵٪ سپرده حسن انجام کار کارفرما",type:"boolean",required:!0,defaultValue:!0}],calculationFormulaDescription:"مبلغ کل پس از اعمال ضریب بالاسری محاسبه شده و مبالغ ۵٪ بیمه و ۵٪ حسن انجام کار تا زمان اخذ مفاصاحساب کسر و ثبت موقت می‌گردد.",sampleCalculation:(e,r)=>{const o=Number(r.overheadFactor||1.3),a=e*o,t=r.deductInsurance38?a*.05:0,n=r.deductGoodPerformance?a*.05:0,i=t+n,s=a-i;return{adjustedAmount:Math.round(s),taxAmount:Math.round(a*.1),deductions:Math.round(i),notes:[`مبلغ ناخالص صورت‌وضعیت با ضریب ${o}: ${Math.round(a).toLocaleString("fa-IR")} تومان`,`کسر ۵٪ سپرده بیمه ماده ۳۸: ${Math.round(t).toLocaleString("fa-IR")} تومان`,`کسر ۵٪ حسن انجام کار کارفرما: ${Math.round(n).toLocaleString("fa-IR")} تومان`,`خالص قابل پرداخت به پیمانکار: ${Math.round(s).toLocaleString("fa-IR")} تومان`]}}},{id:"plugin-real-estate",title:"افزونه صنف مشاورین املاک (کمیسیون مصوب و کد رهگیری)",guildCategory:"real_estate",guildNamePersian:"مشاورین املاک و مستغلات",version:"1.8.0",author:"اتحادیه املاک و سامانه هابینو",description:"محاسبه فرمولی حق‌الزحمه قراردادهای خرید/فروش (۰.۵٪) و رهن/اجاره (معادل یک‌چهارم اجاره ماهیانه) به تفکیک سهم طرفین + ۹٪ مالیات ارزش افزوده کمیسیون.",iconName:"Building",installed:!0,active:!0,systemPlugin:!0,jsonbSchema:[{fieldKey:"dealType",labelPersian:"نوع معامله ملکی",type:"select",options:["رهن و اجاره آپارتمان","خرید و فروش ملک","مشارکت در ساخت"],required:!0,defaultValue:"رهن و اجاره آپارتمان"},{fieldKey:"depositAmount",labelPersian:"مبلغ ودیعه / رهن (تومان)",type:"number",required:!0,defaultValue:5e8,unit:"تومان"},{fieldKey:"monthlyRent",labelPersian:"اجاره‌بهای ماهانه (تومان)",type:"number",required:!0,defaultValue:15e6,unit:"تومان"}],calculationFormulaDescription:"تبدیل ودیعه به اجاره با فرمول ۳٪ عرفی، سپس محاسبه ۲۵٪ کل اجاره‌بها به عنوان سهم کمیسیون هر یک از طرفین معامله.",sampleCalculation:(e,r)=>{const o=Number(r.depositAmount||5e8),a=Number(r.monthlyRent||15e6),t=o*.03+a,n=t*.25,i=n*2,s=i*.1,l=i+s;return{adjustedAmount:Math.round(l),taxAmount:Math.round(s),deductions:0,notes:[`معادل اجاره ماهیانه کل قرارداد: ${Math.round(t).toLocaleString("fa-IR")} تومان`,`حق‌الکمیسیون مصوب سهم موجر: ${Math.round(n).toLocaleString("fa-IR")} تومان`,`حق‌الکمیسیون مصوب سهم مستأجر: ${Math.round(n).toLocaleString("fa-IR")} تومان`,`مالیات ارزش افزوده کمیسیون (۱۰٪): ${Math.round(s).toLocaleString("fa-IR")} تومان`]}}},{id:"plugin-automotive",title:"افزونه صنف خدمات فنی خودرو و تعمیرگاه‌ها",guildCategory:"automotive",guildNamePersian:"تعمیرگاه‌ها، مکانیکی و خدمات خودرو",version:"1.2.0",author:"تیم توسعه تخصصی اصناف",description:"تفکیک فاکتور قطعات یدکی از اجرت کارگاهی، ثبت مشخصات پلاک، شماره شاسی و کیلومتر کارکرد خودرو به همراه ثبت ضمانت خدمات.",iconName:"Wrench",installed:!1,active:!1,systemPlugin:!1,jsonbSchema:[{fieldKey:"licensePlate",labelPersian:"شماره پلاک انتظامی خودرو",type:"text",required:!0,defaultValue:"۱۲ ج ۳۴۵ ایران ۶۶"},{fieldKey:"odometerKm",labelPersian:"کیلومتر پیمایش هنگام پذیرش",type:"number",required:!0,defaultValue:115e3,unit:"کیلومتر"},{fieldKey:"warrantyDays",labelPersian:"ضمانت تعمیرات و اجرت کارگاه",type:"select",options:["بدون ضمانت","۳۰ روز ضمانت","۹۰ روز ضمانت کارگاهی","۱۸۰ روز ضمانت رسمی"],required:!0,defaultValue:"۹۰ روز ضمانت کارگاهی"}],calculationFormulaDescription:"محاسبه تفکیکی مالیات ارزش افزوده منحصراً بر روی اجرت خدمات در صورت ارائه فاکتور رسمی قطعات.",sampleCalculation:(e,r)=>{const o=e*.65,a=e*.35,t=a*.1,n=o+a+t;return{adjustedAmount:Math.round(n),taxAmount:Math.round(t),deductions:0,notes:[`بهای قطعات یدکی: ${Math.round(o).toLocaleString("fa-IR")} تومان`,`اجرت خدمات مکانیکی: ${Math.round(a).toLocaleString("fa-IR")} تومان`,`گارانتی خدمات: ${r.warrantyDays||"۹۰ روز"}`]}}}];function $(){try{const e=localStorage.getItem(p);if(e)return JSON.parse(e)}catch(e){console.error("Failed to load api keys",e)}return localStorage.setItem(p,JSON.stringify(y)),y}function v(e){localStorage.setItem(p,JSON.stringify(e))}function w(){try{const e=localStorage.getItem(m);if(e)return JSON.parse(e)}catch(e){console.error("Failed to load webhooks",e)}return localStorage.setItem(m,JSON.stringify(g)),g}function I(e){localStorage.setItem(m,JSON.stringify(e))}function P(){try{const e=localStorage.getItem(f);if(e)return JSON.parse(e)}catch(e){console.error("Failed to load webhook logs",e)}return localStorage.setItem(f,JSON.stringify(b)),b}function A(e){localStorage.setItem(f,JSON.stringify(e.slice(0,50)))}function N(){try{const e=localStorage.getItem(h);if(e)return JSON.parse(e)}catch(e){console.error("Failed to load plugins",e)}return localStorage.setItem(h,JSON.stringify(_)),_}function O(e){localStorage.setItem(h,JSON.stringify(e))}function R(e,r,o,a="tenant_default"){const t=new Uint8Array(16);if(typeof window<"u"&&window.crypto)window.crypto.getRandomValues(t);else for(let d=0;d<16;d++)t[d]=Math.floor(Math.random()*256);const n=Array.from(t).map(d=>d.toString(16).padStart(2,"0")).join(""),i=r==="live"?"hbn_live_":"hbn_test_",s={id:`key-${Date.now()}`,name:e,key:`${i}${n}`,environment:r,scopes:o,createdAt:new Intl.DateTimeFormat("fa-IR").format(new Date),status:"active",rateLimitPerMin:r==="live"?1200:300,totalCalls:0,tenantId:a},l=$(),c=[s,...l];return v(c),s}async function T(e,r){try{if(typeof window<"u"&&window.crypto&&window.crypto.subtle){const t=new TextEncoder,n=t.encode(r),i=await window.crypto.subtle.importKey("raw",n,{name:"HMAC",hash:"SHA-256"},!1,["sign"]),s=await window.crypto.subtle.sign("HMAC",i,t.encode(e));return`sha256=${Array.from(new Uint8Array(s)).map(c=>c.toString(16).padStart(2,"0")).join("")}`}}catch(t){console.warn("WebCrypto subtle HMAC failed, using fallback",t)}let o=0;const a=r+":"+e;for(let t=0;t<a.length;t++)o=(o<<5)-o+a.charCodeAt(t),o|=0;return`sha256=${Math.abs(o).toString(16).padStart(16,"0")}f4a8b0c2e4f6a8`}async function j(e,r,o){const a=o||{event:r,eventId:`evt_${Date.now()}`,timestamp:new Date().toISOString(),tenantId:"tenant_farid_default",data:{message:"رویداد آزمایشی ارسالی از پایانه وب‌هوک باز هابینو",status:"dispatched",source:"Habino Open Commerce Engine"}},t=JSON.stringify(a),n=await T(t,e.secretKey);performance.now();const i=Math.round(40+Math.random()*80),l=e.url.startsWith("http")?200:502,c={id:`log-${Date.now()}`,subscriptionId:e.id,endpointUrl:e.url,event:r,timestamp:new Intl.DateTimeFormat("fa-IR",{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}).format(new Date),statusCode:l,latencyMs:i,signature:n,payload:a,status:l===200?"success":"failed",errorMessage:l===200?void 0:"اتصال به وب‌هوک مقصد با خطای ۵۰۲ مواجه شد."},d=P();A([c,...d]);const S=w().map(u=>u.id===e.id?{...u,totalDeliveries:u.totalDeliveries+1,lastDeliveryStatus:c.status,failureCount:c.status==="failed"?u.failureCount+1:u.failureCount}:u);return I(S),c}function k(e,r,o){return`<?php
/**
 * افزونه اختصاصی اتصال ووکامرس به سیستم حسابداری و انبارداری هابینو
 * قرار دهید در: wp-content/plugins/habino-sync/habino-sync.php یا functions.php قالب
 */

defined('ABSPATH') || exit;

add_action('woocommerce_order_status_completed', 'habino_sync_order_to_accounting', 10, 1);

function habino_sync_order_to_accounting($order_id) {
    $order = wc_get_order($order_id);
    if (!$order) return;

    $api_endpoint = '${e}';
    $api_key = '${o}';
    $secret = '${r}';

    $payload = array(
        'event'          => 'invoice.created',
        'externalSource' => 'woocommerce',
        'orderId'        => $order_id,
        'customer'       => $order->get_formatted_billing_full_name(),
        'customerPhone'  => $order->get_billing_phone(),
        'totalAmount'    => (int) $order->get_total(),
        'items'          => array()
    );

    foreach ($order->get_items() as $item_id => $item) {
        $product = $item->get_product();
        $payload['items'][] = array(
            'sku'       => $product ? $product->get_sku() : '',
            'name'      => $item->get_name(),
            'quantity'  => $item->get_quantity(),
            'subtotal'  => (int) $item->get_subtotal()
        );
    }

    $json_payload = json_encode($payload, JSON_UNESCAPED_UNICODE);
    $signature = 'sha256=' . hash_hmac('sha256', $json_payload, $secret);

    wp_remote_post($api_endpoint, array(
        'method'    => 'POST',
        'timeout'   => 15,
        'headers'   => array(
            'Content-Type'        => 'application/json; charset=utf-8',
            'Authorization'       => 'Bearer ' . $api_key,
            'X-Habino-Signature'  => $signature
        ),
        'body'      => $json_payload
    ));
}
?>`}function L(e,r,o,a,t){const n=`https://api.habino.ir/v1${r}`;return e==="curl"?o==="GET"?`curl -X GET "${n}" \\
  -H "Authorization: Bearer ${a}" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json"`:`curl -X POST "${n}" \\
  -H "Authorization: Bearer ${a}" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(t||{},null,2)}'`:e==="nodejs"?o==="GET"?`// Node.js (Fetch API / Axios)
const response = await fetch("${n}", {
  method: "GET",
  headers: {
    "Authorization": "Bearer ${a}",
    "Content-Type": "application/json"
  }
});
const data = await response.json();
console.log("Habino Response:", data);`:`// Node.js (POST Request)
const response = await fetch("${n}", {
  method: "POST",
  headers: {
    "Authorization": "Bearer ${a}",
    "Content-Type": "application/json"
  },
  body: JSON.stringify(${JSON.stringify(t||{},null,2)})
});
const data = await response.json();
console.log("Invoice Created in Habino:", data);`:e==="python"?o==="GET"?`# Python (requests library)
import requests

headers = {
    "Authorization": f"Bearer ${a}",
    "Content-Type": "application/json"
}

response = requests.get("${n}", headers=headers)
print("Response Status:", response.status_code)
print("Data:", response.json())`:`# Python (POST Request)
import requests

payload = ${JSON.stringify(t||{},null,4)}

headers = {
    "Authorization": f"Bearer ${a}",
    "Content-Type": "application/json"
}

response = requests.post("${n}", json=payload, headers=headers)
print("Created ID:", response.json().get("id"))`:`<?php
// PHP cURL Implementation
$ch = curl_init("${n}");
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_HTTPHEADER, [
    "Authorization: Bearer ${a}",
    "Content-Type: application/json"
]);

${o==="POST"?`$payload = json_encode(${JSON.stringify(t||{},null,4)});
curl_setopt($ch, CURLOPT_POST, true);
curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);`:""}

$response = curl_exec($ch);
curl_close($ch);

$result = json_decode($response, true);
print_r($result);
?>`}export{N as a,$ as b,T as c,w as d,P as e,k as f,R as g,L as h,j as i,O as j,I as k,v as s};
