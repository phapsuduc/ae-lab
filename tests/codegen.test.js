// Sinh project cho chip x driver x link x style, kiem tra khong crash va cac loi da biet khong quay lai
// (ESP8266 SPI.begin 4 tham so, S2 + NimBLE, L298N thieu canh bao jumper, A4950 bi gan nSLEEP).
// Chu y: chi kiem tra SINH code, khong phai build. Build that: PlatformIO tren may that.
// Chay: node tests/codegen.test.js
const {assignPins}=require('../public/pins.js');
const {generateProject}=require('../public/codegen.js');
let n=0,bad=0,spi=0,s2=0,miss=0,a4=0;
for(const chip of ['ESP32','ESP32-S3','ESP32-C3','ESP32-S2','ESP8266'])for(const driver of ['TB6612','L298N','DRV8833','A4950','BTS7960'])for(const link of ['Bluetooth','WiFi','RF','ESP-NOW'])for(const style of ['arduino','espidf']){
 try{
  const pc={chip,driver,nMot:2,drvCh:2,servo:false,encoder:false,line:null,obstacle:null,i2c:[],rf:link==='RF',can:false,link};
  const pins=assignPins(pc);
  const cfg={type:'diff2',link,addons:[],chip,driver,nMot:2,pinCfg:pc};
  const p=generateProject({cfg,pins,style});
  const all=Object.entries(p.files).map(([k,v])=>k+'\n'+v).join('\n');
  n++;
  if(chip==='ESP8266'&&link==='RF'&&/SPI\.begin\(PIN/.test(all))spi++;
  if(chip==='ESP32-S2'&&link==='Bluetooth'&&/NimBLE/.test(all))s2++;
  if(driver==='L298N'&&!/jumper/.test(all))miss++;
  if(driver==='A4950'&&/nSLEEP|DRV8833/.test(all))a4++;
 }catch(e){bad++;if(bad<4)console.log(chip,driver,link,style,e.message)}
}
console.log({n,bad,spi,s2,miss,a4});

if(bad||spi||s2||miss||a4){console.error('FAIL: codegen smoke');process.exit(1)}
