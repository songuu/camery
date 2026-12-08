import {useEffect,useLayoutEffect,useRef,useState,type RefObject,type PointerEvent as ReactPointerEvent,type KeyboardEvent as ReactKeyboardEvent} from 'react';
import type {BlockingLayout} from '@camery/ir/blocking-plan';

type Frame={x:number;y:number;width:number;height:number};
type Point={x:number;y:number};
const MAX_ZOOM=32;
const clamp=(value:number,minimum:number,maximum:number)=>Math.max(minimum,Math.min(maximum,value));
function fitFloor(floor:BlockingLayout['floor']|null):Frame{
  // A minimum display span keeps extremely narrow declared floors navigable without altering their coordinates.
  const width=Math.max(floor?.widthM??1,.001)*1.12,height=Math.max(floor?.depthM??1,.001)*1.12;
  return {x:((floor?.widthM??1)-width)/2,y:((floor?.depthM??1)-height)/2,width,height};
}
function boundFrame(frame:Frame,fit:Frame):Frame{return {...frame,x:clamp(frame.x,fit.x,fit.x+fit.width-frame.width),y:clamp(frame.y,fit.y,fit.y+fit.height-frame.height)};}
function worldPoint(event:{clientX:number;clientY:number},inverse:DOMMatrix):Point|null{
  const value=new DOMPoint(event.clientX,event.clientY).matrixTransform(inverse);return Number.isFinite(value.x)&&Number.isFinite(value.y)?{x:value.x,y:value.y}:null;
}

/** View navigation owns no creative coordinates, frozen plans, edit history, or server requests. */
export function useBlockingViewport(svg:RefObject<SVGSVGElement|null>,floor:BlockingLayout['floor']|null,visible:boolean){
  const key=floor?JSON.stringify([floor.widthM,floor.depthM]):'',fit=fitFloor(floor);
  const [saved,setSaved]=useState<{key:string;frame:Frame}|null>(null),frame=saved?.key===key?saved.frame:fit;
  const live=useRef({key,fit,frame,visible:visible&&floor!==null});live.current={key,fit,frame,visible:visible&&floor!==null};
  const pan=useRef<{key:string;pointerId:number;element:SVGSVGElement;inverse:DOMMatrix;at:Point;before:Frame}|null>(null);
  const [panning,setPanning]=useState(false),[pixels,setPixels]=useState<{key:string;width:number;units:number}|null>(null);
  const zoom=fit.width/frame.width,unitsPerPixel=pixels?.key===key?pixels.units*frame.width/pixels.width:Math.max(frame.width,frame.height)/600;
  function finishPan(pointerId?:number,notify=true){
    const pending=pan.current;if(!pending||pointerId!==undefined&&pending.pointerId!==pointerId)return;pan.current=null;
    if(notify)setPanning(false);
    if(pending.element.hasPointerCapture(pending.pointerId))pending.element.releasePointerCapture(pending.pointerId);
  }
  useEffect(()=>{if(!visible||pan.current?.key!==key){finishPan();setPanning(false);}},[key,visible]);
  useEffect(()=>()=>finishPan(undefined,false),[]);
  useLayoutEffect(()=>{
    const element=svg.current;if(!element||!visible||!floor)return;let previousScale:number|null=null;
    const measure=()=>{
      const matrix=element.getScreenCTM(),scale=matrix?Math.hypot(matrix.a,matrix.b):0;if(!Number.isFinite(scale)||scale<=0)return;
      if(previousScale!==null&&previousScale!==scale)finishPan();previousScale=scale;
      setPixels(previous=>previous?.key===key&&previous.width===frame.width&&previous.units===1/scale?previous:{key,width:frame.width,units:1/scale});
    };
    measure();const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);observer?.observe(element);window.addEventListener('resize',measure);
    return()=>{observer?.disconnect();window.removeEventListener('resize',measure);};
  },[svg,key,frame.width,frame.height,visible]);
  function show(next:Frame){const now=live.current;if(!now.visible)return;const bounded=boundFrame(next,now.fit);live.current={...now,frame:bounded};setSaved({key:now.key,frame:bounded});}
  function fitView(){if(!live.current.visible)return;finishPan();show(live.current.fit);}
  function changeZoom(factor:number){
    const now=live.current;if(!now.visible||!Number.isFinite(factor)||factor<=0)return;finishPan();
    const nextZoom=clamp(now.fit.width/now.frame.width*factor,1,MAX_ZOOM),width=now.fit.width/nextZoom,height=now.fit.height/nextZoom;
    show({x:now.frame.x+(now.frame.width-width)/2,y:now.frame.y+(now.frame.height-height)/2,width,height});
  }
  function shift(horizontal:number,vertical:number){const now=live.current;if(!now.visible)return;finishPan();show({...now.frame,x:now.frame.x+horizontal*now.frame.width,y:now.frame.y+vertical*now.frame.height});}
  function reveal(point:Point){
    const now=live.current;if(!now.visible)return;const f=now.frame,marginX=f.width*.1,marginY=f.height*.1;
    const x=point.x<f.x+marginX?point.x-marginX:point.x>f.x+f.width-marginX?point.x-f.width+marginX:f.x;
    const y=point.y<f.y+marginY?point.y-marginY:point.y>f.y+f.height-marginY?point.y-f.height+marginY:f.y;
    if(x!==f.x||y!==f.y){finishPan();show({...f,x,y});}
  }
  function startPan(event:ReactPointerEvent<SVGSVGElement>){
    const now=live.current,background=event.target===event.currentTarget||event.target instanceof Element&&event.target.getAttribute('data-blocking-floor')==='true';
    if(!now.visible||pan.current||event.button!==1&&!(event.button===0&&background))return;
    const matrix=event.currentTarget.getScreenCTM();if(!matrix)return;
    try{
      const inverse=matrix.inverse(),at=worldPoint(event,inverse);if(!at)return;
      event.preventDefault();event.currentTarget.focus({preventScroll:true});event.currentTarget.setPointerCapture(event.pointerId);
      pan.current={key:now.key,pointerId:event.pointerId,element:event.currentTarget,inverse,at,before:now.frame};setPanning(true);
    }catch{return;}
  }
  function movePan(event:ReactPointerEvent<SVGSVGElement>){
    const pending=pan.current,now=live.current;if(!pending||pending.pointerId!==event.pointerId||pending.key!==now.key||!now.visible)return;
    // Use the pointer-down transform throughout the gesture; a moving viewBox must not feed back into its own delta.
    const at=worldPoint(event,pending.inverse);if(at)show({...pending.before,x:pending.before.x-(at.x-pending.at.x),y:pending.before.y-(at.y-pending.at.y)});
  }
  function keyboard(event:ReactKeyboardEvent<SVGSVGElement>){
    if(event.target!==event.currentTarget||event.altKey||event.ctrlKey||event.metaKey||!live.current.visible)return;
    if(event.key==='+'||event.key==='='){event.preventDefault();changeZoom(1.5);}
    else if(event.key==='-'){event.preventDefault();changeZoom(1/1.5);}
    else if(event.key==='Home'){event.preventDefault();fitView();}
    else{const step=event.shiftKey?0.5:0.2,direction=event.key==='ArrowLeft'?[-step,0]:event.key==='ArrowRight'?[step,0]:event.key==='ArrowUp'?[0,-step]:event.key==='ArrowDown'?[0,step]:null;if(direction){event.preventDefault();shift(direction[0]!,direction[1]!);}}
  }
  return {viewBox:`${frame.x} ${frame.y} ${frame.width} ${frame.height}`,zoom,canZoomIn:zoom<MAX_ZOOM,canZoomOut:zoom>1,unitsPerPixel,panning:panning&&visible,fitView,changeZoom,shift,reveal,startPan,movePan,finishPan,keyboard,isPanning:()=>pan.current!==null};
}
