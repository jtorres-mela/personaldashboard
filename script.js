(function setupBackground() {
  // Default set of static landscape images (Unsplash + Pexels), used when no
  // custom backgrounds are configured or the API is unreachable.
  const DEFAULTS = [
    'https://images.unsplash.com/photo-1501785888041-af3ef285b470?auto=format&fit=crop&w=1800&q=80',
    'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=1800&q=80',
    'https://images.unsplash.com/photo-1500534314209-a25ddb2bd429?auto=format&fit=crop&w=1800&q=80',
    'https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=1800&q=80',
    'https://images.unsplash.com/photo-1469474968028-56623f02e42e?auto=format&fit=crop&w=1800&q=80',
    'https://images.unsplash.com/photo-1439853949127-fa647821eba0?auto=format&fit=crop&w=1800&q=80',
    'https://images.pexels.com/photos/417173/pexels-photo-417173.jpeg',
    'https://images.pexels.com/photos/30489052/pexels-photo-30489052.jpeg',
    'https://images.pexels.com/photos/30644958/pexels-photo-30644958.jpeg',
    'https://images.pexels.com/photos/16528447/pexels-photo-16528447.jpeg',
    'https://images.pexels.com/photos/1287124/pexels-photo-1287124.jpeg',
    'https://images.pexels.com/photos/914682/pexels-photo-914682.jpeg',
    'https://images.pexels.com/photos/3637060/pexels-photo-3637060.jpeg',
    'https://images.pexels.com/photos/5769308/pexels-photo-5769308.jpeg',
    'https://images.pexels.com/photos/552785/pexels-photo-552785.jpeg',
    'https://images.pexels.com/photos/3408744/pexels-photo-3408744.jpeg',
    'https://images.pexels.com/photos/547114/pexels-photo-547114.jpeg',
    'https://images.pexels.com/photos/460621/pexels-photo-460621.jpeg'
  ];

  let activeList = DEFAULTS;
  let currentUrl = null;

  const pick = (arr) => {
    if (arr.length === 1) return arr[0];
    let url = currentUrl;
    while (url === currentUrl) {
      url = arr[Math.floor(Math.random() * arr.length)];
    }
    return url;
  };

  // Preload so a broken URL never blanks the page. The sequence guard makes
  // sure a slow-loading earlier image never overwrites a newer one.
  let applySeq = 0;
  const applyBackground = (url) => {
    const seq = ++applySeq;
    const img = new Image();
    img.onload = () => {
      if (seq !== applySeq) return;
      currentUrl = url;
      document.body.style.backgroundImage = `url('${url}')`;
    };
    img.src = url;
  };

  applyBackground(pick(DEFAULTS));

  fetch('/api/backgrounds')
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data) return;
      const custom = (data.urls || []).map((b) => b.url);
      if (custom.length > 0) {
        activeList = custom;
        applyBackground(pick(custom));
      }
      const rotateSec = Number(data.rotate_sec) || 0;
      if (rotateSec > 0 && activeList.length > 1) {
        setInterval(() => applyBackground(pick(activeList)), rotateSec * 1000);
      }
    })
    .catch(() => {});
})();
