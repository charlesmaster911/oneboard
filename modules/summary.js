// 2026-12-18에 「된 것과 안 된 것」을 뺐다. 배포 직후 잠깐 옛 main.js가 이 파일을 찾을 수 있어 이름만 남긴다.
// ponytail: 다음 배포 때 이 파일과 build-config.js의 'summary.js'를 함께 지운다.
export { installNotices } from './notices.js';
export const installSummary = () => ({ setUser() {} });
