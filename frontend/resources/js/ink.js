// The glyph is drawn locally in polar coordinates. No fonts, masks or image files.
function inkRandom(key) {
	let n = 2166136261;
	for (const c of key) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
	return () => {
		n ^= n << 13;
		n ^= n >>> 17;
		n ^= n << 5;
		return (n >>> 0) / 4294967296;
	};
}

function inkNoise(random) {
	const field = Float32Array.from({length: 65536}, () => random() * 2 - 1);
	const smooth = x => x*x*(3-2*x);
	return (x, y) => {
		const i = Math.floor(x), j = Math.floor(y);
		const a = smooth(x-i), b = smooth(y-j);
		const l = i & 255, r = (i+1) & 255, t = (j & 255)*256, u = ((j+1) & 255)*256;
		return (field[t+l]*(1-a) + field[t+r]*a)*(1-b) + (field[u+l]*(1-a) + field[u+r]*a)*b;
	};
}

// Backlit haze behind the glass. Render once, independently of viewport size.
let inkMistCache;
function inkMist(canvas) {
	const w = canvas.width = 960, h = canvas.height = 640;
	const ctx = canvas.getContext('2d');
	if (inkMistCache) return ctx.putImageData(inkMistCache,0,0);
	const random = inkRandom('glass');
	const noise = inkNoise(random);
	const fog = ctx.createImageData(w,h);
	for (let j=0; j<h; j++) {
		for (let i=0; i<w; i++) {
			const x = i/w-.5, y = j/h-.5;
			const edge = Math.pow(3*x*x+3*y*y, 1.7);
			let f = 0;
			for (let k=1; k<=32; k*=2) f += noise(x*k*3+7, y*k*4+6)/k;
			const v = 249.5 - 36*edge - 18*y + (8+edge*7)*f;
			const offset = 4*(j*w+i);
			fog.data[offset] = fog.data[offset+1] = fog.data[offset+2] = v;
			fog.data[offset+3] = 255;
		}
	}
	inkMistCache=fog;
	ctx.putImageData(fog,0,0);
}

// The jets and the circle use the same nib. Work in distance along the
// stroke and pressure-scaled distance across it, independent of its path.
function inkNib(random,noise) {
	const normal=()=> (random()+random()+random()+random()-2)*1.73;
	return core=>{
		const drift=normal(), offset=normal()*(core ? .34 : 1.18), z=random()*230;
		const opacity=core ? .052+random()*.16 : .024+random()*.09;
		const width=.28+random()**3*2.1;
		return {opacity,width,across(t,length,pressure) {
			return pressure*(offset+drift*(t/length-.5)*.62)+noise(16*t,z)*(1+Math.abs(offset)*5);
		}};
	};
}

// A folded sheet has two visible hems and a translucent interior. Neighbouring
// strands share a centre line. They bunch up as the sheet turns edge-on.
function inkFold(random,noise,steps) {
	const z=random()*230, bias=random()*1.6-.8;
	const turn=3+random()*6, phase=random()*2*Math.PI, wave=.46+random()*.68;
	const mid=new Float32Array(steps+1), width=new Float32Array(steps+1);
	for (let i=0;i<=steps;i++) {
		const t=i/steps;
		const taper=Math.sin(Math.PI*t);
		const twist=Math.sin(phase+turn*t+noise(t*4,z)*1.2);
		const centre=bias+noise(t*3,z+12)*.65+.16*noise(t*8,z-4);
		mid[i]=taper*centre;
		width[i]=taper*wave*twist;
	}
	return (i,pressure,lane)=>{
		// A non-linear cross-section packs fibres into the turning edges.
		const u=lane*(1.4-.4*lane*lane);
		return (pressure+4)*(mid[i]+width[i]*u);
	};
}

// Preserve the angular spacing and timing of the stains. Vary the side of
// the stroke, pooling and edge shape independently of the book's geometry.
function inkDrops(peaks,random) {
	const drops=[];
	let group=0;
	for (const [angle,h] of peaks.slice(0,9)) {
		const side=random()<.5 ? -1 : 1;
		const a=angle+.27*(random()-.5), offset=49+random()*47+Math.min(h,36)*.48;
		const count=3+Math.floor(random()*3);
		const wash=inkRandom('wash-'+a);
		const inward=group++%3===1;
		for (let j=0;j<count;j++) {
			const theta=a+side*(j ? .012+j*.048*(random()-.27) : random()*.008);
			const gap=offset+(j ? (random()-.5)*43 : random()*4);
			const inside=j===count-1 && wash()<.4 ? !inward : inward;
			const distance=337+(inside ? -.8 : 1)*gap;
			const radius=j ? 1.16+random()*1.1 : 2.38+random()*1.61;
			const opacity=j===1 ? .21+random()*.23 : j ? .38+random()*.56 : .56+random()*.44;
			drops.push({x:Math.cos(theta)*distance,y:Math.sin(theta)*distance,radius,opacity,
				tilt:theta+(wash()-.5)*2.7, stretch:1.02+wash()*.23,
				phase:wash()*Math.PI*2, bleed:.2+wash()*.36});
		}
	}
	return drops;
}

// Both canvases sample the same continuous contour. A small off-centre pool
// and a feathered rim keep even the larger stains from looking stamped on.
function inkStamp(drop,size,paint) {
	const {tilt=0,stretch=1,phase=0,bleed=.2}=drop;
	const scale=size/1000;
	const cx=(drop.x+500)*scale-.5, cy=(drop.y+500)*scale-.5, r=drop.radius*scale;
	const c=Math.cos(tilt), s=Math.sin(tilt), reach=r*stretch*1.65+.5;
	for (let y=Math.ceil(cy-reach);y<=cy+reach;y++) {
		for (let x=Math.ceil(cx-reach);x<=cx+reach;x++) {
			// Supersample only this tiny footprint, once before the animation.
			let density=0;
			for (let j=-1;j<=1;j++) for (let i=-1;i<=1;i++) {
				const dx=x-cx+i/3, dy=y-cy+j/3;
				const u=(c*dx+s*dy)/stretch, v=(c*dy-s*dx)*stretch;
				const a=Math.atan2(v,u);
				const rim=1+.07*Math.sin(2*a-phase)+.085*Math.cos(3*a+phase)+.065*Math.sin(5*a-phase)+.039*Math.cos(8*a+phase);
				const d=Math.hypot(u,v)/(r*rim);
				const cover=Math.min(1,Math.max(0,(1+bleed*.5-d)/bleed));
				density+=cover*(1-.33*Math.min(1,Math.hypot(u/r+.23,v/r-.14)**2));
			}
			if (density>0) paint(y*size+x,255*drop.opacity*density/9);
		}
	}
}

// Diffusion happens in the ink's own coordinates, once per brush or glyph.
// Two transposed running sums keep the cost independent of the plume radius.
// The travelling brush wraps. The circle has transparent margins on all sides.
function inkDiffuse(src,w,h,radius) {
	const tmp=new Float32Array(src.length), out=new Float32Array(src.length);
	const norm=1/(2*radius+1);
	function pass(input,output,width,height) {
		for (let y=0;y<height;y++) {
			const row=y*width;
			let sum=0, left=width-radius, right=radius+1;
			for (let i=-radius;i<=radius;i++) sum+=input[row+(i+width)%width];
			for (let x=0;x<width;x++) {
				output[x*height+y]=sum*norm;
				sum+=input[row+right]-input[row+left];
				if (++left===width) left=0;
				if (++right===width) right=0;
			}
		}
	}
	pass(src,tmp,w,h);
	pass(tmp,out,h,w);
	return out;
}

// Keep a dense centre. A wider, slower veil curls away from the same folds.
function inkSmoke(src,w,h,scale,wrap=false) {
	const core=inkDiffuse(src,w,h,Math.max(1,Math.round(scale)));
	const veil=inkDiffuse(core,w,h,Math.round(7*scale));
	function sample(field,x,y) {
		if (y<0 || y>=h-1) return 0;
		const ix=Math.floor(x), iy=Math.floor(y);
		const left=wrap ? (ix&(w-1)) : ix;
		if (left<0 || left>=w) return 0;
		const i=iy*w+left, j=left===w-1 ? (wrap ? i+1-w : i) : i+1;
		const a=field[i]+(field[j]-field[i])*(x-ix);
		const b=field[i+w]+(field[j+w]-field[i+w])*(x-ix);
		return a+(b-a)*(y-iy);
	}
	return (x,y,dx,dy)=>{
		const ink=.72*sample(src,x,y)+.28*sample(core,x,y);
		const haze=sample(veil,x+dx*.28,y+dy*.28);
		return ink+(1-ink)*haze*.53;
	};
}
// Shared by the startup worker and subsequent in-page redraws.
function inkRaster(layer, size, key, marks, still, previous, previewSize) {
	const random = inkRandom(key);
	const noise = inkNoise(random);
	const tau = 2*Math.PI;
	const normal = () => (random()+random()+random()+random()-2)*1.73;
	const phase = random()*tau;
	const book = !!marks[0]?.profile;
	const points = marks.map(m => m.angle);
	const peaks = [];
	for (const mark of marks) {
		const h = book ? 10+21*mark.pressure : 19 + 3*Math.log2(mark.weight) + 4*random();
		let peak=mark.angle;
		if (book) {
			const bins=mark.profile;
			const high=Math.max(...bins);
			const centre=(bins.indexOf(high)+bins.lastIndexOf(high)+1)/(2*bins.length);
			peak+=mark.span*(centre-.5)*.82;
		}
		peaks.push([peak,h,.046+mark.pressure*.056,mark.kind,mark.lean]);
		if (mark.kind==='voice') peaks.push([mark.angle+.145,h*.8,.04,'voice',-mark.lean]);
	}
	// Smaller folds belong to the shared circular stroke.
	for (let i=0; i<7; i++) peaks.push([random()*tau, random()*9+2, .018+random()*.094]);
	// Vary the load along the stroke. A few long, heavy pulls alternate
	// with thin connecting threads, without shifting the track boundaries.
	const swell=a=>.5+.5*Math.sin(3*a+phase+1.24*noise(Math.cos(a)*2,Math.sin(a)*2));
	for (const peak of peaks) {
		const k=swell(peak[0]);
		peak[1]=Math.min(45,peak[1]*(.66+1.16*k));
		peak[2]*=.64+.84*k;
	}
	// Sample the pen's pressure and curvature once. Adjacent fibres share these contours.
	const curve = Array.from({length:4096}, (_,i) => {
		const a=i*tau/4096, c=Math.cos(a), s=Math.sin(a);
		let p = 5.2 + 4.6*Math.sin(5*a+phase) + noise(10*c,10*s)*3;
		for (const [b,h,w] of peaks) {
			const d = (1-Math.cos(a-b))/(w*w);
			if (d<6) p += h*Math.exp(-d);
		}
		if (book) {
			const t=storyTrackAt(marks,a);
			const u=(storyOffset(a)-t.start)/t.span;
			const pressure=storyPressure(t,u);
			// Taper at the seam without cutting the common thread.
			const taper=Math.min(1,Math.min(u,1-u)*t.span*18);
			p=1.2+taper*Math.min(39, (.27+pressure)*Math.max(1,p)+pressure**2*34);
		}
		const load=swell(a);
		p=Math.min(48,p*(.17+1.74*load*load));
		const r=337+12*noise(3*c,3*s)+4.7*noise(9*c,9*s)+1.5*noise(51*c,51*s);
		return [c,s,r,Math.max(.7,p)];
	});
	const at = a => curve[Math.round(a*4096/tau)&4095];
	layer.width = layer.height = size;
	const pen = layer.getContext('2d', {willReadFrequently:true});
	const scale = size/1000;
	pen.setTransform(scale,0,0,scale,size/2,size/2);
	pen.lineCap = 'round';
	pen.lineJoin = 'round';
	pen.strokeStyle = '#070707';
	const line = (opacity, width) => {
		pen.globalAlpha = opacity;
		pen.lineWidth = width;
		pen.stroke();
	};
	// The outer strands taper towards the dense centre at both ends.
	const nib=inkNib(random,noise);
	for (let i=0; i<860; i++) {
		const a = random()*tau, length = .025 + random()**2*.87;
		const fibre=nib(i<470);
		pen.beginPath();
		for (let t=0; t<length; t+=.004) {
			const [c,s,r,p]=at(a+t);
			const falloff=Math.min(1,t*12,(length-t)*12);
			const d=r+fibre.across(t,length,p)*(i<470 ? 1 : .62*falloff);
			pen.lineTo(c*d,s*d);
		}
		line(fibre.opacity,fibre.width);
	}
	// Lay the two hems and their shared translucent sheet along the curve.
	for (let i=0;i<22;i++) {
		const start=(i+random()*.65)*tau/22, length=.56+random()*.86;
		const fold=inkFold(random,noise,250);
		for (let f=-12;f<=12;f++) {
			const hem=Math.abs(f)===12;
			pen.beginPath();
			for (let j=0;j<=250;j++) {
				const [c,s,r,p]=at(start+j*length/250);
				const radius=r+fold(j,p*.92,f/12)*Math.min(1,.31+p*.08);
				pen.lineTo(c*radius,s*radius);
			}
			line(hem ? .48 : .064,hem ? 1.45 : .94);
		}
	}
	// Gather the cloth at pressure peaks. The fold opens into a translucent
	// fan, then turns back into the main line as it thins.
	const foldRandom=inkRandom(key+'-folds');
	for (const [a,h,w,kind,lean=0] of peaks) {
		const strength=Math.min(1.4,h/25);
		const layers=Math.ceil(strength*(kind==='knot' ? 9 : 5));
		for (let i=0;i<layers;i++) {
			const start=a-w*(1.5+foldRandom()*2);
			const length=a-start+w*(1.8+foldRandom()*3);
			const fold=inkFold(foldRandom,noise,96);
			const lanes=h>32 ? 20 : 12;
			const offset=(foldRandom()-.5)*h*(i%3===0 ? 1.27 : .86);
			for (let f=-lanes;f<=lanes;f++) {
				pen.beginPath();
				for (let j=0;j<=96;j++) {
					const t=j/96, v=t*(1-t)*4;
					const [c,s,r]=at(start+t*length);
					const fan=fold(j,h*(i%3===0 ? .96 : .72),f/lanes)+offset+lean*h*(t-.5);
					const d=r+v*fan*(1+.21*noise(t*6+i,f*.38/lanes+13));
					pen.lineTo(c*d,s*d);
				}
				line((Math.abs(f)===lanes ? .39 : 1.38/lanes)*Math.min(1,strength),1.35);
			}
		}
	}
	// A pressure peak jets a bundle of filaments out of the stroke.
	// The same velocity field bends neighbouring strands into folds.
	for (const [a,h,,kind,lean=0] of peaks) {
		for (let j=0; j<14; j++) {
			const origin = a+normal()*.047;
			const sign = kind==='image' ? 1 : random()<.44 ? -1 : 1;
			const length = 12+random()**2*(24+Math.min(h,36)*1.93);
			const tail = kind==='path' ? 1.21 : kind==='knot' ? .74 : kind==='nib' ? .52 : 1;
			const tilt=normal()*.44+lean*.63, curl=normal()*.41, z=random()*230;
			const spread = random()*.019;
			for (let f=0; f<32; f++) {
				const base=origin+normal()*spread, bend=(tilt+normal()*.105)*tail;
				const end=length*(.45+random()*.72)*(kind==='nib' ? .56 : 1);
				const start=normal()*3;
				pen.beginPath();
				for (let d=0; d<end; d+=1.25) {
					const t=d/length;
					const [c,s,r]=at(base+d*(bend+t*curl+noise(t*2,z)*.26)/337);
					const radius=r+sign*d*(1.01-.34*t)+start+noise(d*.037,z+50)*d*.16;
					pen.lineTo(c*radius,s*radius);
				}
				line(f===0 ? .54 : .027+random()**3*.21,.31+random()**4*1.52);
			}
		}
	}
	// Fork fine veins from a shared stem. Each division inherits the direction
	// of its parent. A daughter line starts exactly on the turning point.
	const branchRandom=inkRandom(key+'-veins');
	function vein(x,y,angle,length,width,opacity,depth) {
		const z=branchRandom()*230;
		const bend=(branchRandom()-.5)*1.55;
		const steps=Math.ceil(length/2);
		let fork;
		pen.beginPath();
		pen.moveTo(x,y);
		for (let i=1;i<=steps;i++) {
			const t=i/steps;
			const dir=angle+bend*t+.64*noise(t*6,z);
			if (x*x+y*y>456*456) break;
			x+=Math.cos(dir)*length/steps;
			y+=Math.sin(dir)*length/steps;
			pen.lineTo(x,y);
			if (i===Math.ceil(steps*.52)) fork=[x,y,dir];
		}
		line(opacity,width);
		if (!depth || !fork) return;
		const sign=branchRandom()<.5 ? -1 : 1;
		vein(fork[0],fork[1],fork[2]+sign*(.3+.5*branchRandom()),length*.66,width*.78,opacity*.74,depth-1);
		vein(x,y,angle+bend-sign*.18,length*.57,width*.69,opacity*.61,depth-1);
	}
	for (const [a,h,,kind,lean=0] of peaks) {
		const count=kind ? 3 : 1;
		const side=branchRandom()<.5 ? 1 : -1;
		for (let i=0;i<count;i++) {
			const start=a+(branchRandom()-.5)*.23;
			const [c,s,r]=at(start);
			const dir=start+lean*.38+side*(.62+.32*i);
			const length=20+branchRandom()*Math.min(h,30)*1.94;
			vein(c*r,s*r,dir,length,1.35,.52,3);
			if (kind) vein(c*r,s*r,dir+.18,length*.84,1,.37,2);
		}
	}
	// Sweeping fans leave the ring at a shallow angle. At a few bends a
	// second, shorter branch crosses the stroke almost at right angles.
	const edgePhase=branchRandom()*tau;
	for (let i=0;i<5;i++) {
		const start=edgePhase+(i+branchRandom()*.55)*tau/5;
		const [c,s,r]=at(start);
		const side=branchRandom()<.5 ? 1 : -1;
		const dir=start+side*1.1;
		const length=55+branchRandom()*22;
		for (let j=0;j<4;j++) {
			vein(c*r,s*r,dir+side*(j-1)*.19,length*(1-j*.08),1.85-j*.21,.68-j*.07,4);
		}
		if (i%2===0) {
			const a=start-side*.14, [x,y,d]=at(a);
			vein(x*d,y*d,a-side*.23,48,1.78,.72,4);
			vein(x*d,y*d,a-side*.46,43,1.23,.52,3);
		}
	}
	const drops=inkDrops(peaks,inkRandom(key+'-drops'));
	// Advect the pigment through a multi-scale flow field. Warp only the ink annulus.
	const pixels = pen.getImageData(0,0,size,size);
	const alpha=new Float32Array(size*size);
	for (let k=0;k<alpha.length;k++) alpha[k]=pixels.data[k*4+3]/255;
	const smoke=inkSmoke(alpha,size,size,scale);
	pixels.data.fill(0);
	const gapAt=angle=>Math.min(1,Math.max(0,(.86-Math.cos(angle-phase))*12));
	const visibleDrops=marks.length ? drops : drops.filter(d=>gapAt(Math.atan2(d.y,d.x))===1);
	function stamp() {
		for (const drop of visibleDrops) inkStamp(drop,size,(index,amount)=>{
			const k=4*index+3;
			pixels.data[k]=Math.max(pixels.data[k],amount);
		});
	}
	// A regular redraw includes the drops in its wet-pixel list. On entry
	// keep them separate until after sampling the body for the moving canvas.
	const entering=still && previewSize;
	if (!entering) stamp();
	const wet = [];
	const pigment = new Uint8Array(still ? 0 : size*size);
	const arrival = new Uint8Array(still ? 0 : size*size);
	const startAngle = points[0] ?? phase;
	for (let j=0; j<size; j++) {
		const y = j/scale-500;
		for (let i=0; i<size; i++) {
			const x = i/scale-500, d = x*x+y*y;
			if (d<205*205 || d>488*488) continue;
			const u=noise(x*.027+42,y*.027), v=noise(x*.027+84,y*.027);
			const px=x+u*10, py=y+v*10;
			const a=noise(px*.065+17,py*.065), b=noise(px*.065,py*.065+29);
			const sx=i+(u*4.7+a*3.23+noise(x*.145,y*.145)*1.36+.63*noise(x*.32+5,y*.32))*scale;
			const sy=j+(v*4.7+b*3.23+noise(x*.145+37,y*.145)*1.36+.63*noise(x*.32,y*.32))*scale;
			const idx=(j*size+i)*4;
			pixels.data[idx]=pixels.data[idx+1]=pixels.data[idx+2]=6;
			const gap=marks.length ? 1 : gapAt(Math.atan2(y,x));
			const body=smoke(sx,sy,(u*14+a*5)*scale,(v*14+b*5)*scale);
			const density=Math.round(Math.max(pixels.data[idx+3],255*gap*body));
			pixels.data[idx+3]=density;
			if ((!density && !previous?.data[idx+3]) || still) continue;
			// Seven ink fronts meet. Long capillaries fill later than the dense core.
			const arc = Math.abs(Math.sin((Math.atan2(y,x)-startAngle)*3.5));
			const fringe = Math.min(1,Math.abs(Math.sqrt(d)-337)/75);
			const delay = arc*.52+fringe*.27+.105*noise(x*.04,y*.04)+.035*noise(x*.22,y*.22);
			arrival[idx/4] = Math.max(0, Math.min(215,(delay+.06)*225));
			pigment[idx/4] = density;
			wet.push(idx+3);
		}
	}

	if (entering) {
		const alpha=inkEntryAlpha(pixels,previewSize);
		stamp();
		return {pixels,alpha,drops:visibleDrops};
	}
	return {pixels, wet, pigment, arrival};
}

// Sample just the target alpha. Avoid reading back the GPU canvas and
// accidentally baking the last live plume into transparent areas.
function inkEntryAlpha({data,width},size) {
	const scale=width/size;
	const settled=new Uint8ClampedArray(size*size);
	for (let y=0,k=0;y<size;y++) {
		const v=(y+.5)*scale-.5, iy=Math.floor(v), fy=v-iy;
		for (let x=0;x<size;x++,k++) {
			const u=(x+.5)*scale-.5, ix=Math.floor(u), fx=u-ix;
			const i=4*(iy*width+ix)+3, j=i+width*4;
			const a=data[i]+(data[i+4]-data[i])*fx;
			const b=data[j]+(data[j+4]-data[j])*fx;
			settled[k]=a+(b-a)*fy;
		}
	}
	return settled;
}

async function inkStartupRaster(size,key,marks,previewSize) {
	if (!window.Worker || !window.OffscreenCanvas) return null;
	let worker,timer;
	try {
		worker=new Worker('/resources/js/ink-worker.js');
		// Transfer only the geometry. Tracks can contain thousands of personal records.
		const geometry=marks.map(({angle,pressure,lean,kind,weight,start,span,profile})=>
			({angle,pressure,lean,kind,weight,start,span,profile}));
		return await new Promise(resolve=>{
			timer=setTimeout(()=>resolve(null),4000);
			worker.onmessage=e=>resolve(e.data);
			worker.onerror=e=>{e.preventDefault(); resolve(null);};
			worker.postMessage({size,key,marks:geometry,previewSize});
		});
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
		worker?.terminate();
	}
}

async function inkGlyph(canvas,key,marks,previous) {
	const size=canvas.width=canvas.height=Math.min(1600,Math.max(900,Math.ceil(canvas.clientWidth*devicePixelRatio)));
	if (previous?.width!==size) previous=null;
	const entry=document.getElementById('app-loader');
	const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
	const still=!!entry?.place || reduced;
	const raster=entry?.place ? await inkStartupRaster(size,key,marks,entry.inkSize) : null;
	const {pixels,wet,pigment,arrival,alpha,drops}=raster ||
		inkRaster(document.createElement('canvas'),size,key,marks,still,previous,entry?.inkSize);
	const ctx = canvas.getContext('2d');
	const glyph = {
		pixels: still ? pixels : new ImageData(pixels.data.slice(),size,size),
		visible: pixels,
		finish() {
			stopped = true;
			this.visible = this.pixels;
			canvas.dataset.state = 'ink';
		}
	};
	let start, stopped = false;
	if (entry?.isConnected && entry.place && !reduced) {
		canvas.dataset.state = 'bloom';
		entry.place(canvas,glyph,alpha,drops);
		return glyph;
	}
	canvas.dataset.state = still ? 'ink' : 'bloom';
	if (still) {
		ctx.putImageData(pixels,0,0);
		return glyph;
	}
	for (const offset of wet) pixels.data[offset] = previous?.data[offset] || 0;
	if (previous) ctx.putImageData(pixels,0,0);
	function bloom(now) {
		if (stopped || !canvas.isConnected) return;
		if (!start && !canvas.closest('.opacity0')) start = now;
		if (start) {
			const t = Math.min(255,(now-start)*.18);
			for (const offset of wet) {
				const i = offset >> 2;
				const from=previous?.data[offset] || 0;
				pixels.data[offset] = from+(pigment[i]-from)*Math.max(0,Math.min(1,(t-arrival[i])/40));
			}
			ctx.putImageData(pixels,0,0);
			if (t===255) {
				glyph.finish();
				return;
			}
		}
		requestAnimationFrame(bloom);
	}
	requestAnimationFrame(bloom);
	return glyph;
}

async function openingInk(canvas) {
	const marks = [.4,2.2,4.9].map((angle,i) => ({angle, weight:1, pressure:.48, kind:['path','voice','image'][i], lean:.4}));
	const motion = inkMotion(canvas,await inkGlyph(canvas,'prologue',marks));
	const button = canvas.closest('button');
	inkGestures(button,motion);
	button.dispose = motion.dispose;
	return motion;
}
