import type {WorkspaceSvg,BlockSvg} from 'blockly';

// Pixel-space scroll offsets have the opposite sign from workspace coordinates.
export function revealAxis(start:number,size:number,offset:number,extent:number){
  const pad=Math.min(24,extent/8);
  if(size>extent-2*pad||start+offset<pad)return pad-start;
  if(start+size+offset>extent-pad)return extent-pad-start-size;
  return offset;
}

export function revealBlock(w:WorkspaceSvg,b:BlockSvg){
  const {viewWidth,viewHeight}=w.getMetrics();
  if(!viewWidth||!viewHeight)return;
  const p=b.getRelativeToSurfaceXY();
  const x=revealAxis(p.x*w.scale,b.width*w.scale,w.scrollX,viewWidth);
  const y=revealAxis(p.y*w.scale,b.height*w.scale,w.scrollY,viewHeight);
  if(x!==w.scrollX||y!==w.scrollY)w.scroll(x,y);
}

export function frameWorkspace(w:WorkspaceSvg){
  const {viewWidth,viewHeight}=w.getMetrics();
  if(!viewWidth||!viewHeight)return false;
  const first=w.getTopBlocks(true)[0];
  if(first){
    w.zoomToFit();
    if(w.scale>1){w.setScale(1);w.scrollCenter();}
    revealBlock(w,first);
  }
  return true;
}
