import {useEffect,useRef} from 'react';

type Particle={
 x:number;
 y:number;
 vx:number;
 vy:number;
 r:number;
 accent:boolean;
 alpha:number;
 phase:number;
};

export function LoginParticles(){
 const canvasRef=useRef<HTMLCanvasElement|null>(null);

 useEffect(()=>{
  const canvas=canvasRef.current;
  if(!canvas)return;
  const ctx=canvas.getContext('2d');
  if(!ctx)return;

  const reducedMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false;
  let width=window.innerWidth;
  let height=window.innerHeight;
  let dpr=Math.min(window.devicePixelRatio||1,2);
  let raf=0;
  let particles:Particle[]=[];
  const pointer={x:-9999,y:-9999,active:false};

  function seedParticles(){
   const count=Math.max(46,Math.min(96,Math.floor((width*height)/16500)));
   particles=Array.from({length:count},(_,i)=>({
    x:Math.random()*width,
    y:Math.random()*height,
    vx:(Math.random()-0.5)*0.55,
    vy:(Math.random()-0.5)*0.55,
    r:1.8+Math.random()*2.0,
    accent:i%3===0,
    alpha:0.45+Math.random()*0.4,
    phase:Math.random()*Math.PI*2,
   }));
  }

  function resize(){
   if(!canvas||!ctx)return;
   width=window.innerWidth;
   height=window.innerHeight;
   dpr=Math.min(window.devicePixelRatio||1,2);
   canvas.width=Math.floor(width*dpr);
   canvas.height=Math.floor(height*dpr);
   canvas.style.width=`${width}px`;
   canvas.style.height=`${height}px`;
   ctx.setTransform(dpr,0,0,dpr,0,0);
   seedParticles();
  }

  function drawFrame(now:number){
   if(!ctx)return;
   ctx.clearRect(0,0,width,height);
   const linkDist=155;
   const linkDistSq=linkDist*linkDist;
   const pointerDist=195;
   const pointerDistSq=pointerDist*pointerDist;

   // Update positions
   if(!reducedMotion){
    for(const p of particles){
     if(pointer.active){
      const dx=pointer.x-p.x;
      const dy=pointer.y-p.y;
      const d2=dx*dx+dy*dy;
      if(d2>16&&d2<pointerDistSq){
       const pull=(1-Math.sqrt(d2)/pointerDist)*0.012;
       p.vx+=dx/Math.sqrt(d2)*pull;
       p.vy+=dy/Math.sqrt(d2)*pull;
      }
     }
     // Gentle velocity damping so drift stays calm
     p.vx*=0.994;
     p.vy*=0.994;
     const speed=Math.hypot(p.vx,p.vy);
     if(speed<0.12){
      p.vx+=(Math.random()-0.5)*0.03;
      p.vy+=(Math.random()-0.5)*0.03;
     }else if(speed>0.85){
      p.vx=(p.vx/speed)*0.85;
      p.vy=(p.vy/speed)*0.85;
     }
     p.x+=p.vx;
     p.y+=p.vy;
     if(p.x<-24)p.x=width+24;
     else if(p.x>width+24)p.x=-24;
     if(p.y<-24)p.y=height+24;
     else if(p.y>height+24)p.y=-24;
    }
   }

   // Draw soft connections between nearby particles
   ctx.lineWidth=1;
   for(let i=0;i<particles.length;i++){
    const a=particles[i];
    for(let j=i+1;j<particles.length;j++){
     const b=particles[j];
     const dx=a.x-b.x;
     const dy=a.y-b.y;
     const d2=dx*dx+dy*dy;
     if(d2<linkDistSq){
      const t=1-Math.sqrt(d2)/linkDist;
      const isAccent=a.accent||b.accent;
      ctx.strokeStyle=isAccent
       ?`rgba(0, 113, 227, ${(t*t*0.28).toFixed(3)})`
       :`rgba(100, 116, 139, ${(t*t*0.22).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(a.x,a.y);
      ctx.lineTo(b.x,b.y);
      ctx.stroke();
     }
    }
    if(pointer.active){
     const dx=a.x-pointer.x;
     const dy=a.y-pointer.y;
     const d2=dx*dx+dy*dy;
     if(d2<pointerDistSq){
      const t=1-Math.sqrt(d2)/pointerDist;
      ctx.strokeStyle=`rgba(0, 113, 227, ${(t*0.36).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(a.x,a.y);
      ctx.lineTo(pointer.x,pointer.y);
      ctx.stroke();
     }
    }
   }

   // Draw particles with subtle breathing pulse
   for(const p of particles){
    const pulse=reducedMotion?1:0.82+0.18*Math.sin(now*0.0016+p.phase);
    const alpha=p.alpha*pulse;
    if(p.accent){
     ctx.fillStyle=`rgba(0, 113, 227, ${(alpha*0.18).toFixed(3)})`;
     ctx.beginPath();
     ctx.arc(p.x,p.y,p.r*2.4,0,Math.PI*2);
     ctx.fill();
    }
    ctx.fillStyle=p.accent
     ?`rgba(0, 113, 227, ${(alpha*0.9).toFixed(3)})`
     :`rgba(71, 85, 105, ${(alpha*0.65).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(p.x,p.y,p.r,0,Math.PI*2);
    ctx.fill();
   }
  }

  function loop(now:number){
   if(!document.hidden)drawFrame(now);
   if(!reducedMotion)raf=window.requestAnimationFrame(loop);
  }

  function onPointerMove(e:PointerEvent){
   pointer.x=e.clientX;
   pointer.y=e.clientY;
   pointer.active=true;
  }
  function onPointerLeave(){
   pointer.active=false;
  }

  resize();
  drawFrame(performance.now());
  if(!reducedMotion)raf=window.requestAnimationFrame(loop);

  window.addEventListener('resize',resize,{passive:true});
  window.addEventListener('pointermove',onPointerMove,{passive:true});
  window.addEventListener('pointerleave',onPointerLeave,{passive:true});

  return ()=>{
   if(raf)window.cancelAnimationFrame(raf);
   window.removeEventListener('resize',resize);
   window.removeEventListener('pointermove',onPointerMove);
   window.removeEventListener('pointerleave',onPointerLeave);
  };
 },[]);

 return <canvas ref={canvasRef} className="lan-login-particles" aria-hidden="true"/>;
}
