// File writers: PNG with print resolution, SVG (cut line, with or without the embedded bitmap), and a PDF with a spot-colour cut path.
const Export = (() => {
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const toBlob = c => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('The image is too large for this browser')), 'image/png'));

  async function png(canvas, pxPerMm) {
    const src = new Uint8Array(await (await toBlob(canvas)).arrayBuffer());
    const c = new Uint8Array(21), v = new DataView(c.buffer), ppm = Math.round(pxPerMm * 1000);
    v.setUint32(0, 9); c.set([112, 72, 89, 115], 4); v.setUint32(8, ppm); v.setUint32(12, ppm); c[16] = 1;
    v.setUint32(17, crc(c.subarray(4, 17)));
    return new Blob([src.subarray(0, 33), c, src.subarray(33)], { type: 'image/png' });
  }

  const d = (paths, k, fy = y => y) => paths.map(p => 'M' + p.map(q => (q[0] * k).toFixed(3) + ' ' + fy(q[1] * k).toFixed(3)).join('L') + 'Z').join('');

  const dataUrl = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b); });

  // With a bitmap, artwork and cut line are separate named layers. xlink:href is what older design and cutting apps read.
  async function svg(paths, w, h, mmPerPx, name, bitmap) {
    const W = (w * mmPerPx).toFixed(3), H = (h * mmPerPx).toFixed(3), id = name.replace(/[^\w-]/g, '_').replace(/^(?![A-Za-z_])/, '_');
    const image = bitmap ? `<g id="Artwork"><image x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none" xlink:href="${await dataUrl(bitmap)}"/></g>` : '';
    return new Blob([`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">${image}<g id="${id}"><path d="${d(paths, mmPerPx)}" fill="none" stroke="#ec008c" stroke-width="0.1"/></g></svg>`], { type: 'image/svg+xml' });
  }

  const deflate = async u8 => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

  async function pdf(canvas, paths, w, h, mmPerPx, name, cmyk) {
    const pt = 72 / 25.4, W = w * mmPerPx * pt, H = h * mmPerPx * pt, k = mmPerPx * pt, cw = canvas.width, ch = canvas.height;
    const data = canvas.getContext('2d').getImageData(0, 0, cw, ch).data, n = cw * ch, ink = cmyk ? Cmyk.convert(data) : new Uint8Array(n * 3), al = new Uint8Array(n);
    for (let i = 0; i < n; i++) { if (!cmyk) { ink[i * 3] = data[i * 4]; ink[i * 3 + 1] = data[i * 4 + 1]; ink[i * 3 + 2] = data[i * 4 + 2]; } al[i] = data[i * 4 + 3]; }
    const spot = [...new TextEncoder().encode(name)].map(c => /[\w-]/.test(String.fromCharCode(c)) ? String.fromCharCode(c) : '#' + c.toString(16).padStart(2, '0')).join('');
    const line = paths.map(p => p.map((q, i) => `${(q[0] * k).toFixed(3)} ${(H - q[1] * k).toFixed(3)} ${i ? 'l' : 'm'}`).join('\n') + '\nh').join('\n');
    const enc = s => new TextEncoder().encode(s), parts = [], off = []; let len = 0;
    const put = x => { x = typeof x === 'string' ? enc(x) : x; parts.push(x); len += x.length; };
    const obj = (dict, stream) => { off.push(len); put(`${off.length} 0 obj\n`); if (stream) { put(`<<${dict}/Length ${stream.length}>>\nstream\n`); put(stream); put('\nendstream'); } else put(`<<${dict}>>`); put('\nendobj\n'); };
    put('%PDF-1.4\n%'); put(new Uint8Array([226, 227, 207, 211, 10]));
    obj('/Type/Catalog/Pages 2 0 R' + (cmyk ? '/OutputIntents[<</Type/OutputIntent/S/GTS_PDFX/OutputConditionIdentifier(FOGRA39)/RegistryName(http://www.color.org)/Info(Coated FOGRA39)>>]' : ''));
    obj('/Type/Pages/Kids[3 0 R]/Count 1');
    obj(`/Type/Page/Parent 2 0 R/MediaBox[0 0 ${W.toFixed(3)} ${H.toFixed(3)}]${cmyk ? '/Group<</S/Transparency/CS/DeviceCMYK>>' : ''}/Contents 4 0 R/Resources<</XObject<</Im 5 0 R>>/ExtGState<</Op<</OP true/op true/OPM 1>>>>/ColorSpace<</Cut[/Separation/${spot}/DeviceCMYK<</FunctionType 2/Domain[0 1]/C0[0 0 0 0]/C1[0 1 0 0]/N 1>>]>>>>`);
    obj('/Filter/FlateDecode', await deflate(enc(`q ${W.toFixed(3)} 0 0 ${H.toFixed(3)} 0 0 cm /Im Do Q\nq /Op gs /Cut CS 1 SCN 0.25 w\n${line}\nS Q`)));
    const im = `/Type/XObject/Subtype/Image/Width ${cw}/Height ${ch}/BitsPerComponent 8/Filter/FlateDecode`;
    obj(im + `/ColorSpace/${cmyk ? 'DeviceCMYK' : 'DeviceRGB'}/SMask 6 0 R`, await deflate(ink));
    obj(im + '/ColorSpace/DeviceGray', await deflate(al));
    const x = len;
    put(`xref\n0 7\n0000000000 65535 f \n${off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size 7/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }
  return { png, svg, pdf };
})();
