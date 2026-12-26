/** Visual grammars shared by the teaching director, UI and HTML renderer. */
export const STYLE_PRESETS = {
  chalk: {
    id: 'chalk',
    name: '黑板板书',
    en: 'CHALK & CHALK TALK',
    description: '深绿黑板、粉笔字与手绘圈注，像老师在黑板前一步步推导。',
    sceneLabel: '板书推导',
    dark: true,
    colors: { bg: '#0f2a22', ink: '#f8f1dc', accent: '#ffd166', accent2: '#7ce3c4', card: '#153a30', cardAlt: '#1a463a', muted: '#a8cbbd' },
    fonts: { display: '"Playfair Display", cursive', body: 'Inter, sans-serif', mono: '"Space Mono", monospace' },
  },
  blueprint: {
    id: 'blueprint',
    name: '科技蓝图',
    en: 'ENGINEERING BLUEPRINT',
    description: '工程网格、坐标标记与发光线条，适合数理、算法与原理拆解。',
    sceneLabel: '蓝图推演',
    dark: true,
    colors: { bg: '#071a30', ink: '#e8f5ff', accent: '#42d9ff', accent2: '#ffe066', card: '#0c2946', cardAlt: '#103653', muted: '#93bdd8' },
    fonts: { display: '"Space Mono", monospace', body: 'Inter, sans-serif', mono: '"Space Mono", monospace' },
  },
  editorial: {
    id: 'editorial',
    name: '杂志编辑',
    en: 'EDITORIAL FEATURE',
    description: '纸感留白、衬线大字、细分隔线与时装杂志式网格，适合人文与阅读课。',
    sceneLabel: '专题特写',
    dark: false,
    colors: { bg: '#f3eee4', ink: '#1f1c18', accent: '#d64b2a', accent2: '#1f6b63', card: '#fcf8ef', cardAlt: '#e9e0d0', muted: '#71695f' },
    fonts: { display: '"Playfair Display", serif', body: 'Inter, sans-serif', mono: '"Space Mono", monospace' },
  },
  notebook: {
    id: 'notebook',
    name: '手账笔记',
    en: 'STUDY NOTES',
    description: '米色横线纸、荧光笔高亮和胶带贴纸，亲切的课堂手写笔记感。',
    sceneLabel: '笔记精讲',
    dark: false,
    colors: { bg: '#fbf1d7', ink: '#3b3028', accent: '#ff6b6b', accent2: '#2f80ed', card: '#fff9e9', cardAlt: '#ffe7a3', muted: '#8a7968' },
    fonts: { display: 'Nunito, sans-serif', body: 'Inter, sans-serif', mono: '"Space Mono", monospace' },
  },
  papercraft: {
    id: 'papercraft',
    name: '纸艺拼贴',
    en: 'PAPER CUT LAB',
    description: '层叠彩纸、错位标签与手工拼贴形状，活泼有触感，适合通识与低年级。',
    sceneLabel: '拼贴实验',
    dark: true,
    colors: { bg: '#143e39', ink: '#fff8e8', accent: '#ff7b5a', accent2: '#ffd166', card: '#1e544c', cardAlt: '#2b6b5e', muted: '#b8d8cd' },
    fonts: { display: 'Outfit, sans-serif', body: 'Inter, sans-serif', mono: '"Space Mono", monospace' },
  },
  neonlab: {
    id: 'neonlab',
    name: '未来实验室',
    en: 'NEON LAB',
    description: '深空背景、荧光青柠与品红发光节点，适合信息科技与前沿科学。',
    sceneLabel: '实验演示',
    dark: true,
    colors: { bg: '#080a1b', ink: '#f4f7ff', accent: '#baff3d', accent2: '#ff4ecd', card: '#121635', cardAlt: '#191f47', muted: '#a0a9cf' },
    fonts: { display: 'Oswald, sans-serif', body: 'Inter, sans-serif', mono: '"Space Mono", monospace' },
  },
  campus: {
    id: 'campus',
    name: '校园波普',
    en: 'CAMPUS POP',
    description: '明亮撞色、粗黑描边与贴纸色块，节奏轻快，适合导入课与复习课。',
    sceneLabel: '活力课堂',
    dark: false,
    colors: { bg: '#fff3d6', ink: '#16213e', accent: '#ff595e', accent2: '#3a86ff', card: '#ffffff', cardAlt: '#ffd166', muted: '#59657a' },
    fonts: { display: '"Archivo Black", sans-serif', body: 'Inter, sans-serif', mono: '"Space Mono", monospace' },
  },
};

export const STYLE_IDS = Object.keys(STYLE_PRESETS);

export const PATTERN_META = {
  hook: { label: '悬念导入', short: 'HOOK', description: '用一个问题或反差抓住注意力' },
  concept: { label: '概念讲解', short: 'CONCEPT', description: '定义、要点逐条展开' },
  process: { label: '过程拆解', short: 'PROCESS', description: '把步骤或因果变成动态路径' },
  compare: { label: '对比辨析', short: 'COMPARE', description: '左右对照，突出相同与不同' },
  image_explain: { label: '图解观察', short: 'FIGURE', description: '在图片或课件插图上定位、放大并标注' },
  formula: { label: '公式推导', short: 'FORMULA', description: '把符号、条件或规则逐项高亮' },
  example: { label: '例题精讲', short: 'EXAMPLE', description: '带着问题一步步演算或分析' },
  summary: { label: '知识总结', short: 'RECAP', description: '用结构化要点收束整节课' },
};

export const PATTERN_IDS = Object.keys(PATTERN_META);
