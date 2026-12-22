import AppKit
let sizes = [16,32,128,256,512]
for size in sizes {
 for scale in [1,2] {
 let side=CGFloat(size*scale)
 let image=NSImage(size:NSSize(width:side,height:side))
 image.lockFocus()
 let ctx=NSGraphicsContext.current!.cgContext
 ctx.scaleBy(x:side/1024,y:side/1024)
 NSColor(srgbRed:0.08,green:0.14,blue:0.23,alpha:1).setFill()
 NSBezierPath(roundedRect:NSRect(x:65,y:65,width:894,height:894),xRadius:192,yRadius:192).fill()
 ctx.translateBy(x:512,y:512)
 ctx.scaleBy(x:17,y:-17)
 ctx.translateBy(x:-22,y:-22)
 let p=CGMutablePath()
 p.move(to:CGPoint(x:3,y:11))
 p.addQuadCurve(to:CGPoint(x:22,y:2),control:CGPoint(x:5,y:1))
 p.addQuadCurve(to:CGPoint(x:41,y:11),control:CGPoint(x:39,y:1))
 p.addCurve(to:CGPoint(x:22,y:42),control1:CGPoint(x:43,y:23),control2:CGPoint(x:29,y:42))
 p.addCurve(to:CGPoint(x:3,y:11),control1:CGPoint(x:15,y:42),control2:CGPoint(x:1,y:23))
 ctx.addPath(p)
 ctx.setFillColor(NSColor(srgbRed:0.98,green:0.44,blue:0.30,alpha:1).cgColor)
 ctx.fillPath()
 ctx.setLineCap(.round);ctx.setLineWidth(3);ctx.setStrokeColor(NSColor.white.cgColor)
 for (x,y,z) in [(11,18,22),(16,13,26),(22,9,30),(28,14,25),(33,17,21)] {
 ctx.move(to:CGPoint(x:x,y:y));ctx.addLine(to:CGPoint(x:x,y:z));ctx.strokePath()
 }
 image.unlockFocus()
 let png=NSBitmapImageRep(data:image.tiffRepresentation!)!.representation(using:.png,properties:[:])!
 try png.write(to:URL(fileURLWithPath:"target/AppIcon.iconset/icon_\(size)x\(size)\(scale==2 ? "@2x" : "").png"))
 }
}
