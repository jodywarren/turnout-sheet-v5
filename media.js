// Original image files stored locally in IndexedDB, never in SMS or uploaded.
(() => {
  let database;
  function db() {
    if (!database) database = new Promise((resolve,reject) => {
      const req = indexedDB.open("turnout-sheet-media-v1",1);
      req.onupgradeneeded = () => req.result.createObjectStore("turnouts",{keyPath:"key"});
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(Error("Image storage unavailable"));
    }).catch(err => { database = null; throw err; });
    return database;
  }
  async function transact(mode, action) {
    const d = await db();
    return new Promise((resolve,reject) => {
      const tx = d.transaction("turnouts",mode);
      const req = action(tx.objectStore("turnouts"));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error || req.error || Error("Image storage failed"));
    });
  }
  const read = async key => key ? (await transact("readonly",s => s.get(key)))?.items || [] : [];
  const write = (key,items) => transact("readwrite",s => s.put({key,items}));
  const erase = key => key ? transact("readwrite",s => s.delete(key)) : Promise.resolve();
  const draftKey = id => id ? "draft:"+id : "";
  function item(file,kind) {
    if (!file || !/^(image\/(png|jpeg|webp|gif|heic|heif|bmp|avif)|)$/i.test(file.type) ||
        (!file.type && !/\.(png|jpe?g|webp|gif|heic|heif|bmp|avif)$/i.test(file.name)) ||
        !file.size || file.size > 20*1024*1024) throw Error("Choose an image up to 20 MB.");
    return {id:crypto.randomUUID(),kind,name:file.name,blob:file};
  }
  const urls = new WeakMap();
  function release(container) {
    (urls.get(container)||[]).forEach(url => URL.revokeObjectURL(url));
    urls.delete(container);
  }
  function render(container,items,kind,onRemove) {
    release(container);
    container.replaceChildren();
    const current = [];
    for(const entry of items.filter(x => x.kind === kind)) {
      const figure = document.createElement("figure");
      const src = URL.createObjectURL(entry.blob);
      current.push(src);
      const img=document.createElement("img");img.src=src;img.alt=kind==="pager"?"Original pager screenshot":"Incident photo";
      const caption=document.createElement("figcaption");caption.textContent=entry.name;
      const link=document.createElement("a");link.href=src;link.download=entry.name;link.textContent="Save original";
      if(kind==="pager"){
        if(entry.crop instanceof Blob&&entry.crop.size){
          const cropUrl=URL.createObjectURL(entry.crop);current.push(cropUrl);
          const crop=document.createElement("img");crop.src=cropUrl;crop.alt="Cropped emergency pager message";crop.className="pager-crop";figure.append(crop);
        }
        const original=document.createElement("details"), summary=document.createElement("summary");
        summary.textContent=entry.crop?"View original screenshot":"Crop unavailable · view original screenshot";
        original.append(summary,img,caption,link);figure.append(original);
      }else figure.append(img,caption,link);
      if(onRemove) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = "Remove photo";
        b.addEventListener("click",() => onRemove(entry.id));
        figure.append(b);
      }
      container.append(figure);
    }
    urls.set(container,current);
  }
  window.TurnoutMedia = {read,write,erase,draftKey,item,render,release};
})();
