const encoder=new TextEncoder();

export async function sha256Hex(value:string|BufferSource){
 const bytes=typeof value==='string'?encoder.encode(value):value;
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}

export async function sha256Json(value:unknown){
 return sha256Hex(encoder.encode(JSON.stringify(value)));
}
