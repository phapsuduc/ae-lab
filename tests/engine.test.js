// Fuzz engine: 4000 input ngau nhien, khong duoc NaN/undefined/Infinity, khong chon hang het (st:'out').
// Chay: node tests/engine.test.js
const raw=require('../public/data.json'),E=require('../public/engine.js'),P=require('../public/pins.js');
const D={};raw.forEach(g=>D[g.k]=g.items);
const cases=[{type:'diff2',mass:1.5,wheel:65,speed:1,slope:0,link:'WiFi',addons:[]},{type:'diff4',mass:5,wheel:65,speed:1,slope:5,link:'Bluetooth',addons:['encoder']},{type:'rc',mass:5.02,wheel:299,speed:8.31,slope:30.5,link:'RF',addons:['line','imu','power']},{type:'diff2',addons:null,mass:NaN,wheel:0,speed:0}];
for(const c of cases){const r=E.selectParts(D,c);console.log(c.type,'total',r.total,'|',r.slots.map(s=>s.key+':'+(s.opts[0]?s.opts[0].id+(s.opts[0].st==='old'?'(old)':''):'-')).join(' '));console.log('  W:',r.warnings.slice(0,5).map(w=>w.slice(0,100)));}
let bad=0,n=0,old=0,short=0,silent=0;for(let i=0;i<4000;i++){const c={type:['diff2','diff4','rc'][i%3],mass:0.2+Math.random()*30,wheel:30+Math.random()*250,speed:0.1+Math.random()*5,slope:Math.random()*30,link:['WiFi','Bluetooth','ESP-NOW','RF'][i%4],addons:['encoder','line','obstacle','imu','display','power','can'].filter(()=>Math.random()<.3)};try{const r=E.selectParts(D,c);n++;const j=JSON.stringify(r);if(/NaN|undefined|Infinity/.test(j))bad++;r.slots.forEach(s=>{const o=s.opts[0];if(o&&o.st==='out')bad++;if(o&&o.st==='old')old++});
// A4950 chi chiu 3.5 A (datasheet): khong duoc tinh dinh cao hon, nen motor ket > 3.5 A phai co canh bao hoac doi driver
const dv=r.slots.find(s=>s.key==='driver').opts;if(dv.some(o=>/A4950/i.test(o.n)&&o.ipk!==3.5))bad++;if(dv[0]&&dv[0].ipk<r.calc.Istall&&!r.warnings.some(w=>/dòng kẹt/.test(w)))bad++;
// motor mo-men chua chac (kgUnsure) khong duoc dung tren motor khac
const m=r.slots.find(s=>s.key==='motor').opts,u=m.findIndex(o=>o.kgUnsure);if(u>=0&&m.slice(u).some(o=>!o.kgUnsure))bad++;
// chip dung dau khong duoc thieu chan (gpio -1) tru khi da canh bao
if(r.slots.find(s=>s.key==='esp').opts[0]){const lack=P.assignPins(P.cfgFrom(c,r)).warnings.some(w=>/^Hết chân/.test(w)),warned=/thiếu chân GPIO/.test(r.warnings[0]||'');if(lack)short++;if(lack&&!warned){bad++;silent++}}}catch(e){bad++;console.log(e.message)}}
console.log('fuzz',n,'bad',bad,'old-top',old,'thieu-chan(co canh bao)',short-silent,'thieu-chan(im lang)',silent)

if(bad>0){console.error('FAIL: engine fuzz');process.exit(1)}
