import { memo } from 'react';

// Coordinates share the original emblem's projection. Each face is ruled
// between its two edges, so the spacing follows the perspective of the beam.
type Quad = [number,number,number,number,number,number,number,number];
function Face({points, count, shade, width=.33}: {points:Quad;count:number;shade:string;width?:number}) {
 const [a,b,c,d,e,f,g,h]=points;
 let lines='';
 for (let i=0;i<count;i++) {
   const t=(i+.5)/count;
   lines+='M'+(a+(g-a)*t).toFixed(2)+' '+(b+(h-b)*t).toFixed(2)+'L'+(c+(e-c)*t).toFixed(2)+' '+(d+(f-d)*t).toFixed(2);
 }
 return <g>
   <polygon points={points.join(' ')} fill={'url(#'+shade+')'} stroke="#171918" strokeWidth=".26"/>
   <path d={lines} stroke="#111310" strokeWidth={width}/>
 </g>
}
export const Engraving=memo(function Engraving(){
 return <svg className="engraving" aria-hidden="true" viewBox="128 135 208 240">
  <defs>
    <linearGradient id="foil" x1=".1" y1="0" x2=".9" y2="1">
      {['#686961','#fffef5','#efeee8','#96988f','#f3f3ed','#fffdf6','#878984','#454844'].map((color,i)=><stop key={color} offset={i/7} stopColor={color}/>)}
    </linearGradient>
    <linearGradient id="edge" x1="0" y1="0" x2=".45" y2="1">
      <stop stopColor="#090a0a"/><stop offset=".5" stopColor="#636660"/><stop offset=".72" stopColor="#222522"/><stop offset="1" stopColor="#10120f"/>
    </linearGradient>
    <linearGradient id="oxide" x2=".2" y2="1">
      <stop stopColor="#ff632b"/><stop offset=".6" stopColor="#ed3e08"/><stop offset="1" stopColor="#89220c"/>
    </linearGradient>
    <linearGradient id="cap"><stop stopColor="#fffef6"/><stop offset="1" stopColor="#c7c6be"/></linearGradient>
  </defs>
  <g className="beam">
    <Face points={[278,151,290,163,271,268,261,250]} count={75} shade="edge"/>
    <Face points={[294,163,322,163,292,311,274,273]} count={105} shade="foil" width={.48}/>
    <Face points={[280,148,308,148,320,159,293,159]} count={12} shade="cap" width={.16}/>
  </g>
  <g className="beam">
    <Face points={[195,313,203,295,203,355,195,351]} count={47} shade="edge"/>
    <Face points={[207,286,234,224,234,356,207,356]} count={74} shade="foil" width={.65}/>
  </g>
  <g className="beam">
    <Face points={[238,215,302,336,271,336,238,269]} count={23} shade="oxide" width={.13}/>
    <Face points={[238,278,268,339,258,361,238,319]} count={17} shade="edge"/>
    <Face points={[272,340,301,340,291,363,262,363]} count={23} shade="edge"/>
  </g>
  <g className="beam">
    <Face points={[202,160,214,181,147,346,141,329]} count={153} shade="edge" width={.5}/>
    <Face points={[217,182,248,182,175,349,150,349]} count={121} shade="foil" width={.42}/>
    <Face points={[204,156,235,156,248,178,217,178]} count={23} shade="cap" width={.16}/>
  </g>
 </svg>
});
