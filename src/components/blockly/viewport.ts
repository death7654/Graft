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

type Camera={scale:number;x:number;y:number};
const cameraKey='graft.canvas.views.v1';
const views=new Map<string,Camera>();
let initialized=false;
function cameras(){
  if(!initialized){
    initialized=true;
    try{
      const stored=JSON.parse(localStorage.getItem(cameraKey)??'[]');
      if(Array.isArray(stored))for(const row of stored.slice(-80)){
        if(!Array.isArray(row))continue;
        const [key,v]=row;
        if(typeof key==='string'&&v&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&
           Number.isFinite(v.scale)&&v.scale>=.3&&v.scale<=2)views.set(key,v);
      }
    }catch{/* An unreadable preference never blocks loading a project. */}
  }
  return views;
}

export function saveCamera(w:WorkspaceSvg,key:string){
  const {viewWidth,viewHeight}=w.getMetrics();
  if(!viewWidth||!viewHeight)return;
  const records=cameras();
  records.delete(key);
  records.set(key,{scale:w.scale,x:(viewWidth/2-w.scrollX)/w.scale,y:(viewHeight/2-w.scrollY)/w.scale});
  for(const name of records.keys()){if(records.size<=80)break;records.delete(name);}
  try{localStorage.setItem(cameraKey,JSON.stringify([...records]));}catch{/* Retain session views. */}
}

export function restoreCamera(w:WorkspaceSvg,key:string){
  const camera=cameras().get(key);
  if(!camera)return false;
  const {viewWidth,viewHeight}=w.getMetrics();
  if(!viewWidth||!viewHeight)return false;
  w.setScale(camera.scale);
  const x=viewWidth/2-camera.x*w.scale,y=viewHeight/2-camera.y*w.scale;
  // Ignore stale positions when the program was rebuilt with different bounds.
  const visible=w.getTopBlocks(false).some(block=>{
    const pos=block.getRelativeToSurfaceXY(),size=block.getHeightWidth();
    return pos.x*w.scale+x<viewWidth&&(pos.x+size.width)*w.scale+x>0&&
      pos.y*w.scale+y<viewHeight&&(pos.y+size.height)*w.scale+y>0;
  });
  if(!visible)return frameWorkspace(w);
  w.scroll(x,y);
  return true;
}
