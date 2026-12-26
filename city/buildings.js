/* Shared city data: company accents and the ten buildings.
   Loaded before city.js (2D renderer) and city3d.js (3D renderer). */
window.CITY_ACCENT = {
    head:'#c9762f', research:'#2f8a86', production:'#c05a44', publishing:'#3f6fae',
    community:'#b5557f', learning:'#7a58a8', testing:'#4f8a52', infra:'#4a5f86',
    sales:'#a87c1f', analysis:'#1f6f8b'
  };
window.CITY_BUILDINGS = [
    { id:'head', plot:[0,0], ox:0.22, oy:0.22, w:2.55, d:2.55, h:196, roof:'tank', body:'#cf8f45', tiers:[[0,0.66],[0.34,0.22],[0.62,0.12]], crown:true },
    { id:'research', plot:[2,2], ox:0.34, oy:0.34, w:2.30, d:2.30, h:96, roof:'ac', body:'#7fa79c', prop:'dome' },
    { id:'learning', plot:[1,1], ox:0.26, oy:0.26, w:2.45, d:2.45, h:152, roof:'garden', body:'#ab84b8', tiers:[[0,0.52],[0.30,0.26],[0.58,0.14],[0.82,0.08]] },
    { id:'production', plot:[0,2], ox:0.10, oy:0.10, w:3.15, d:3.05, h:64, roof:'vents', body:'#c4735a', prop:'chimney' },
    { id:'analysis', plot:[1,0], ox:0.40, oy:0.40, w:2.30, d:2.30, h:300, base:20, roof:'antenna', body:'#d9bd90', founder:true, spire:true, tiers:[[0,0.82],[0.20,0.18]] },
    { id:'publishing', plot:[0,1], ox:0.34, oy:0.34, w:2.20, d:2.20, h:148, roof:'dish', body:'#7f97bb', prop:'stack', tiers:[[0,0.84],[0.22,0.16]] },
    { id:'testing', plot:[1,2], ox:0.32, oy:0.32, w:2.25, d:2.25, h:78, roof:'ac', body:'#8aa87e', tiers:[[0,0.62],[0.34,0.38]] },
    { id:'community', plot:[1,3], ox:0.30, oy:0.30, w:2.55, d:2.55, h:46, roof:'garden', body:'#c8829c', prop:'wings' },
    { id:'sales', plot:[2,1], ox:0.36, oy:0.36, w:2.20, d:2.20, h:118, roof:'tank', body:'#cfa847', tiers:[[0,0.80],[0.26,0.20]] },
    { id:'infra', plot:[2,0], ox:0.46, oy:0.46, w:2.15, d:2.15, h:214, roof:'dish', body:'#8f98ad', tiers:[[0,0.78],[0.26,0.22]], crown:true }
  ];
