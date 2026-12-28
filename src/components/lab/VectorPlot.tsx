export function VectorPlot({values}:{values:readonly number[]}){
  const low=values.reduce((a,b)=>Math.min(a,b),Infinity);
  const high=values.reduce((a,b)=>Math.max(a,b),-Infinity);
  const stride=Math.ceil(values.length/500);
  return <figure style={{margin:12}}>
    <figcaption>Index plot · {values.length} observations</figcaption>
    <svg viewBox="0 0 320 190" width="100%" role="img" aria-label={'Values from '+low+' to '+high}>
      <path d="M42 10V163H310" stroke="currentColor" opacity=".45" fill="none"/>
      <g fontSize="10" fill="currentColor">
        <text x="38" y="17" textAnchor="end">{+high.toPrecision(4)}</text>
        <text x="38" y="160" textAnchor="end">{+low.toPrecision(4)}</text>
        <text x="46" y="178">1</text><text x="308" y="178" textAnchor="end">{values.length}</text>
      </g>
      {Array.from({length:Math.ceil(values.length/stride)},(_,j)=>j*stride).concat((values.length-1)%stride?[values.length-1]:[]).map(i=>{const v=values[i];return (
        <circle key={i} cx={values.length===1?177:47+i*258/(values.length-1)} cy={high===low?85:157-143*(v-low)/(high-low)} r="3" fill="var(--acc)">
          <title>{i+1} · {v}</title>
        </circle>);})}
    </svg>
    {stride>1&&<small>Sampled every {stride} observations</small>}
  </figure>;
}
