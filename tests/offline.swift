import WebKit
import AppKit

// Open the actual file under file:// with no local web server. The first page
// only embeds trusted fixtures. Never run this harness on a user-supplied page.
let app = NSApplication.shared
let configuration = WKWebViewConfiguration()
configuration.mediaTypesRequiringUserActionForPlayback = []
configuration.websiteDataStore = .nonPersistent()
configuration.userContentController.addUserScript(WKUserScript(source:"const ac=AudioNode.prototype.connect; AudioNode.prototype.connect=function(d,...a){if(d===this.context.destination){const g=this.context.createGain();g.gain.value=0;ac.call(g,d);d=g}return ac.call(this,d,...a)}",injectionTime:.atDocumentStart,forMainFrameOnly:true))
let view = WKWebView(frame: NSRect(x:0,y:0,width:1100,height:840),configuration: configuration)
let window = NSWindow(contentRect:view.frame,styleMask:[.titled],backing:.buffered,defer:false)
window.contentView = view
window.orderFront(nil)
let url = URL(fileURLWithPath:CommandLine.arguments[1])
view.loadFileURL(url,allowingReadAccessTo:url)
let start=Date()
var playing=false
Timer.scheduledTimer(withTimeInterval:0.5,repeats:true){_ in
 view.evaluateJavaScript("""
 (()=>{const b=id=>document.getElementById(id);
 if(!b('status'))return 'loading';
 if(!b('play').disabled && !window.testStarted && b('score').querySelector('svg')){
 const selector=b('display');
 if(!selector || selector.value!==(b('film').hidden?'tab':'both'))return 'initial notation mismatch';
 window.testStarted=true;
 if(!b('film').hidden){b('film').muted=true; b('film').volume=0;}
 b('countIn').value='1';
 b('play').click();
 window.heldForCount = b('play').textContent.startsWith('Count in') && Number(b('seek').value)===0;

 }
 if(window.testStarted && b('play').textContent==='Pause' && Number(b('seek').value)>0 && !window.switched){
   window.switched=Number(b('seek').value);
   b('display').value='notes';b('display').dispatchEvent(new Event('change'));
 }
 if(!window.heldForCount||!window.switched || b('display').value!=='notes'||Number(b('seek').value)<=window.switched||!b('score').querySelector('svg'))return b('status').textContent;
 return JSON.stringify([b('status').textContent,b('play').textContent,b('seek').value,b('tracks').options.length,document.querySelectorAll('svg').length])})()
 """){r,e in
 let s=String(describing:r ?? "loading")
 if let e=e{print(e)}
 if s.contains("\"Pause\""){playing=true}
 if playing && !s.contains("\"0\""){print("Offline playback: "+s);exit(0)}
 if Date().timeIntervalSince(start)>18{print("Offline playback failed: "+s);exit(1)}
 }
}
app.run()
