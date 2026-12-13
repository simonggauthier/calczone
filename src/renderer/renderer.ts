const info = document.getElementById('info');
if (info) {
  const { versions } = window;
  info.textContent = `Electron ${versions.electron()} · Chrome ${versions.chrome()} · Node ${versions.node()}`;
}
