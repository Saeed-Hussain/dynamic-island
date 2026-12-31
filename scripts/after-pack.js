// The island draws without the GPU, so the 3D libraries are only dead weight.
const fs = require('fs');
const path = require('path');

module.exports = async ({ appOutDir }) => {
  for (const file of ['vk_swiftshader.dll', 'vk_swiftshader_icd.json', 'vulkan-1.dll', 'dxcompiler.dll', 'd3dcompiler_47.dll']) {
    fs.rmSync(path.join(appOutDir, file), { force: true });
  }
  if (!fs.existsSync(path.join(appOutDir, 'resources', 'helper.exe'))) throw new Error('helper.exe is missing. Run npm run build:helper first.');
};
