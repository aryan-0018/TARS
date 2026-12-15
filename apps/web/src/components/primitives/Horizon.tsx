import { memo, useId } from 'react';

// Draw each ridge as one continuous plate of engraved strokes. The direction
// of the foreground cuts follows the longest face of the TARS mark.
function ridge(points: number[], layer: number, prefix: string) {
  const height=(x:number)=>{
    const u=Math.max(0,Math.min(points.length-1.001,x*(points.length-1)/720));
    const i=Math.floor(u);
    const irregularity=Math.sin(x*.09+layer)*2.1 + Math.sin(x*.24)*1.2
      + Math.sin(x*.71+layer)*.85 + Math.cos(x*1.49)*.7;
    return points[i]+(points[i+1]-points[i])*(u-i)+irregularity;
  };
  let contour='M0 146', cuts='';
  const pitch=[3.8,3.2,2.7,2.4][layer];
  for(let j=0;j<=(760/pitch);j++){
    const x=+(pitch*j).toFixed(1), y=+height(x).toFixed(1);
    contour+='L'+x+' '+y;
    if(y<146) cuts+='M'+x+' '+y+'L'+(x-(146-y)*.39).toFixed(1)+' 146';
  }
  const silhouette = contour + 'V146Z';
  const clip = prefix + '-ridge-' + layer;
  return <g key={layer} className="horizon-ridge" data-depth={layer}>
    <clipPath id={clip}><path d={silhouette}/></clipPath>
    <path d={silhouette} className="horizon-slope"/>
    <path d={cuts} className="horizon-cuts" clipPath={`url(#${clip})`}
      strokeWidth={[0.8, 1, 1.15, 1.25][layer]}/>
  </g>;
}

export const Horizon=memo(function Horizon(){
  const prefix = useId();
 const fade = prefix + '-fade';
 const sun = prefix + '-sun';
 return <svg className="horizon" viewBox="0 0 720 146" aria-hidden="true">
    <defs>
      <linearGradient id={fade} x2="0%" y2="100%">
        <stop offset=".36" stopColor="white"/>
        <stop offset="1" stopColor="black"/>
      </linearGradient>
      <mask id={prefix + '-scene'}><rect width="720" height="146" fill={`url(#${fade})`}/></mask>
      <linearGradient id={sun} x2="0%" y2="100%">
        <stop className="horizon-sun-top"/>
        <stop offset="1" className="horizon-sun-base"/>
      </linearGradient>
    </defs>
    <g mask={`url(#${prefix}-scene)`}>
    <circle cx="496" cy="66" r="39" fill={`url(#${sun})`}/>
    {[
      [92,91,104,76,88,70,72,55,69,83,68,75,48,70,54,87,90,76,57,68,50,70,60,52,76],
      [63,68,77,57,65,45,33,53,73,78,99,83,98,80,70,82,91,92,88,80,71,91,103,91,86],
      [79,93,80,91,78,85,71,85,81,106,101,110,114,100,108,102,95,100,81,70,78,57,38,50,30],
      [86,99,108,104,116,112,124,113,120,129,132,142,130,132,118,114,118,108,110,101,100,95,87,78,86]
    ].map((points, layer) => ridge(points, layer, prefix))}
    </g>
  </svg>
})
