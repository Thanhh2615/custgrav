/** Host-side Antigravity DOM label normalization and 16-locale recognition (Antigravity 2.42.0+). */

export type HostLabelKind =
  | 'settings'
  | 'modelsUsage'
  | 'models'
  | 'mcpServers'
  | 'refresh'
  | 'refreshQuota'
  | 'orchestratorModel'
  | 'executorModel'
  | 'viewUsage'
  | 'manageApiKey'
  | 'thinkingEffort'
  | 'modelUsage'
  | 'model'
  | 'mainAgent'
  | 'subagent'
  | 'effortWord'
  | 'badgeNew';

const HOST_LABEL_MAP = new Map<HostLabelKind, readonly string[]>([
  [
    'settings',
    [
      'settings',
      'cài đặt',
      'einstellungen',
      'ajustes',
      'paramètres',
      'setelan',
      'impostazioni',
      '設定',
      '설정',
      'configurações',
      'ustawienia',
      'настройки',
      'การตั้งค่า',
      'ayarlar',
      '设置',
    ],
  ],
  [
    'modelsUsage',
    [
      'models & usage',
      'models and usage',
      'model settings',
      'mô hình & mức sử dụng',
      'mô hình và mức sử dụng',
      'modelle & nutzung',
      'modelos y uso',
      'modèles et utilisation',
      'model & penggunaan',
      'modelli e utilizzo',
      'モデルと使用量',
      '모델 및 사용량',
      'modelos e uso',
      'modele i wykorzystanie',
      'модели и использование',
      'โมเดลและการใช้งาน',
      'modeller ve kullanım',
      '模型与用量',
      '模型與用量',
    ],
  ],
  [
    'models',
    [
      'models',
      'model',
      'mô hình',
      'modelle',
      'modell',
      'modelos',
      'modelo',
      'modèles',
      'modèle',
      'modelli',
      'modello',
      'モデル',
      '모델',
      'modele',
      'модели',
      'модель',
      'โมเดล',
      'modeller',
      '模型',
    ],
  ],
  [
    'mcpServers',
    [
      'mcp servers',
      'mcp',
      'máy chủ mcp',
      'mcp-server',
      'servidores de mcp',
      'serveurs mcp',
      'server mcp',
      'mcp サーバー',
      'mcp 서버',
      'servidores mcp',
      'serwery mcp',
      'mcp-серверы',
      'เซิร์ฟเวอร์ mcp',
      'mcp sunucuları',
      'mcp 服务器',
      'mcp 伺服器',
    ],
  ],
  [
    'refresh',
    [
      'refresh',
      'refresh models',
      'làm mới',
      'làm mới mô hình',
      'aktualisieren',
      'modelle aktualisieren',
      'actualizar',
      'actualizar modelos',
      'actualiser',
      'actualiser les modèles',
      'segarkan',
      'segarkan model',
      'perbarui',
      'aggiorna',
      'aggiorna i modelli',
      '更新',
      'モデルを更新',
      '새로고침',
      '모델 새로고침',
      'atualizar',
      'atualizar modelos',
      'odśwież',
      'odśwież modele',
      'обновить',
      'обновить модели',
      'รีเฟรช',
      'รีเฟรชโมเดล',
      'yenile',
      'modelleri yenile',
      '刷新',
      '刷新模型',
      '重新整理',
      '重新整理模型',
    ],
  ],
  [
    'refreshQuota',
    [
      'refresh quota',
      'refresh quota and credit data',
      'refresh quota and credits data',
      'refresh plan and quota',
      'làm mới quota',
      'làm mới dữ liệu quota và credit',
      'làm mới dữ liệu hạn mức và tín dụng',
      'làm mới gói và hạn mức',
      'daten zu kontingent und credits aktualisieren',
      'tarif und kontingent aktualisieren',
      'actualizar datos de cuota y créditos',
      'actualizar plan y cuota',
      'actualiser les données de quota et de crédits',
      'actualiser le forfait et le quota',
      'segarkan data kuota dan kredit',
      'segarkan paket dan kuota',
      'aggiorna i dati su quota e crediti',
      'aggiorna piano e quota',
      '割り当てとクレジットのデータを更新',
      'プランと割り当てを更新',
      '할당량 및 크레딧 데이터 새로고침',
      '요금제 및 할당량 새로고침',
      'atualizar dados de cota e créditos',
      'atualizar plano e cota',
      'odśwież dane o przydziale i kredytach',
      'odśwież pakiet i przydział',
      'обновить данные о квоте и ии-бонусах',
      'обновить тариф и квоту',
      'รีเฟรชข้อมูลโควต้าและเครดิต',
      'รีเฟรชแพ็กเกจและโควต้า',
      'kota ve kredi verilerini yenile',
      'planı ve kotayı yenile',
      '刷新配额和 ai 点数数据',
      '刷新方案和配额',
      '重新整理配額和點數資料',
      '重新整理方案與配額',
      '重新整理方案和配額',
    ],
  ],
  [
    'orchestratorModel',
    [
      'orchestrator model',
      'model orchestrator',
      'mô hình trình điều phối',
      'mô hình điều phối',
      'orchestrator-modell',
      'modelo orquestador',
      'modelo de orquestador',
      'modèle orchestrateur',
      'modello orchestratore',
      'オーケストレータ モデル',
      'オーケストレーター モデル',
      '오케스트레이터 모델',
      'orchestrator 모델',
      'modelo orquestrador',
      'model orkiestratora',
      'модель-оркестратор',
      'โมเดล orchestrator',
      'orkestratör modeli',
      'orchestrator modeli',
      '编排器模型',
      'orchestrator 模型',
      '協調器模型',
    ],
  ],
  [
    'executorModel',
    [
      'executor model',
      'model executor',
      'mô hình trình thực thi',
      'mô hình thực thi',
      'executor-modell',
      'modelo ejecutor',
      'modelo de ejecutor',
      'modèle exécuteur',
      'modello esecutore',
      'エグゼキュータ モデル',
      'エグゼキューター モデル',
      '실행기 모델',
      'executor 모델',
      'modelo executor',
      'model wykonawcy',
      'модель-исполнитель',
      'โมเดล executor',
      'yürütücü modeli',
      'executor modeli',
      '执行器模型',
      '執行器模型',
    ],
  ],
  [
    'viewUsage',
    [
      'view usage',
      'xem mức sử dụng',
      'nutzung ansehen',
      'ver uso',
      "afficher l'utilisation",
      'lihat penggunaan',
      'visualizza utilizzo',
      '使用量を表示',
      '사용량 보기',
      'zobacz wykorzystanie',
      'посмотреть использование',
      'ดูการใช้งาน',
      'kullanımı görüntüle',
      '查看用量',
    ],
  ],
  [
    'manageApiKey',
    [
      'manage api key',
      'api-schlüssel verwalten',
      'gestionar clave de api',
      "gérer la clé d'api",
      'kelola kunci api',
      'gestisci chiave api',
      'api キーの管理',
      'api 키 관리',
      'gerenciar chave de api',
      'zarządzaj kluczem api',
      'управление ключом api',
      'จัดการคีย์ api',
      'api anahtarını yönet',
      'quản lý khoá api',
      'quản lý khóa api',
      '管理 api 密钥',
      '管理 api 金鑰',
    ],
  ],
  [
    'thinkingEffort',
    [
      'thinking effort',
      'mức độ suy luận',
      'mức độ tư duy',
      'denkaufwand',
      'esfuerzo de razonamiento',
      'effort de réflexion',
      'upaya penalaran',
      'sforzo di ragionamento',
      '思考レベル',
      '사고 수준',
      'esforço de raciocínio',
      'nakład rozumowania',
      'уровень рассуждений',
      'ระดับการคิด',
      'düşünme çabası',
      '思考力度',
      '思考程度',
    ],
  ],
  [
    'modelUsage',
    [
      'usage',
      'model usage',
      'mức sử dụng',
      'nutzung',
      'uso',
      'utilisation',
      'penggunaan',
      'utilizzo',
      '使用量',
      '사용량',
      'wykorzystanie',
      'использование',
      'การใช้งาน',
      'kullanım',
      '用量',
    ],
  ],
  ['model', ['model', 'mô hình', 'modell', 'modelo', 'modèle', 'modello', 'モデル', '모델', 'модель', 'โมเดล', '模型']],
  [
    'mainAgent',
    [
      'main agent',
      'hauptagent',
      'agente principal',
      'agent principal',
      'agen utama',
      'agente principale',
      'メイン エージェント',
      '메인 에이전트',
      'główny agent',
      'основной агент',
      'agent หลัก',
      'ana ajan',
      'tác nhân chính',
      '主智能体',
      '主要代理',
    ],
  ],
  [
    'subagent',
    [
      'subagent',
      'sub-ki-agent',
      'subagente',
      'sous-agent',
      'sub-agen',
      'サブエージェント',
      '하위 에이전트',
      'podagent',
      'субагент',
      'agent ย่อย',
      'alt ajan',
      'tác nhân phụ',
      '子智能体',
      '子代理',
      '子代理程式',
    ],
  ],
  [
    'effortWord',
    [
      'minimal',
      'low',
      'medium',
      'high',
      'extra high',
      'extra',
      'xhigh',
      'max',
      'ultra',
      'off',
      'none',
      'niedrig',
      'mittel',
      'hoch',
      'maximal',
      'keine',
      'bajo',
      'medio',
      'alto',
      'máximo',
      'ninguno',
      'faible',
      'moyen',
      'élevé',
      'très élevé',
      'aucun',
      'aucune',
      'rendah',
      'sedang',
      'tinggi',
      'ekstra',
      'maks',
      'tidak ada',
      'basso',
      'nessuno',
      '低',
      '中',
      '高',
      '超高',
      '最大',
      'なし',
      '낮음',
      '보통',
      '높음',
      '매우 높음',
      '최대',
      '없음',
      'baixo',
      'médio',
      'nenhum',
      'niski',
      'średni',
      'wysoki',
      'bardzo wysoki',
      'maksymalny',
      'brak',
      'низкий',
      'средний',
      'высокий',
      'сверхвысокий',
      'макс.',
      'нет',
      'ต่ำ',
      'ปานกลาง',
      'สูง',
      'สูงพิเศษ',
      'สูงสุด',
      'ไม่มี',
      'düşük',
      'orta',
      'yüksek',
      'maks.',
      'hiçbiri',
      'yok',
      'thấp',
      'trung bình',
      'cao',
      'rất cao',
      'tối đa',
      'không có',
      '极高',
      '最高',
      '特高',
      '无',
      '無',
    ],
  ],
  [
    'badgeNew',
    [
      'new',
      'neu',
      'nuevo',
      'nouveau',
      'baru',
      'novità',
      'nuova',
      '新着',
      '新機能',
      '新規作成',
      '신규',
      '새로 만들기',
      'novo',
      'nowość',
      'nowa',
      'новинка',
      'создать',
      'ใหม่',
      'yeni',
      'mới',
      '新',
      '新功能',
      '新建',
      '全新',
      '新增',
    ],
  ],
]);

const EFFORT_WORD_SET = new Set<string>(HOST_LABEL_MAP.get('effortWord') ?? []);
const MAX_EFFORT_WORD_TOKENS = Math.max(1, ...Array.from(EFFORT_WORD_SET, (word) => word.split(' ').length));
const EXTRA_BADGE_WORD_SET = new Set<string>(['beta', 'preview', 'pro', 'free']);
const NON_ALPHABETIC_BADGE_SET = new Set<string>([
  '新着',
  '新機能',
  '新規作成',
  '新功能',
  '新建',
  '全新',
  '新增',
  '新',
  '신규',
  '새로 만들기',
  'ใหม่',
]);
const ROLE_MENU_BASE_ALIASES = ['orchestrator', 'executor'] as const;
const FOOTER_AGENT_ALIASES: readonly string[] = [
  ...(HOST_LABEL_MAP.get('mainAgent') ?? []),
  ...(HOST_LABEL_MAP.get('subagent') ?? []),
];
const ROLE_MENU_ALIASES: readonly string[] = [...ROLE_MENU_BASE_ALIASES, ...FOOTER_AGENT_ALIASES];
const CASELESS_SCRIPT_CHAR_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
const CASELESS_SCRIPT_END_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]$/u;
const PREFIX_BOUNDARY_CHARS = new Set([' ', ':', '：', ',', '、', '-', '–', '—', '(', '（']);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const NEW_BADGE_LATIN_RE = new RegExp(
  `(?:^|[^\\p{L}\\p{N}])(?:${(HOST_LABEL_MAP.get('badgeNew') ?? [])
    .filter((word) => !NON_ALPHABETIC_BADGE_SET.has(word))
    .map(escapeRegExp)
    .join('|')})(?:$|[^\\p{L}\\p{N}])`,
  'iu',
);

const NEW_BADGE_ISOLATED_RE = new RegExp(
  `(?:^|[\\s([{\\u3008-\\u3011（【·•\\-–—,:：/])(?:${Array.from(NON_ALPHABETIC_BADGE_SET)
    .map(escapeRegExp)
    .join('|')})(?:$|[\\s)\\]}\\u3008-\\u3011）】·•\\-–—,:：/])`,
  'u',
);

const BYOK_INACTIVE_PATTERN =
  /(?:^|[^\p{L}\p{N}])(?:inactive|inaktiv|inactiv[aeo]|inactif|inattiv[ao]|inativ[ao]|nonaktif|nicht\s+aktiv|no\s+activ[ao]|non\s+acti[fv][ae]?|non\s+attiv[ao]|não\s+ativ[ao]|tidak\s+aktif|(?:etkin|aktif)\s+değil|devre\s+dışı|неактив\p{L}*|не\s+актив\p{L}*)(?:$|[^\p{L}\p{N}])|(?:không|chưa|ngừng)(?:\s+(?:còn|được|thể))?\s+(?:hoạt động|kích hoạt)|(?:無効|非アクティブ|비활성|미활성|활성화되지|ไม่(?:ได้)?ใช้งาน|ปิดใช้งาน|未启用|未啟用|已停用|停用|未使用|不可用|无可用|無可用|非使用中)/iu;

const BYOK_ACTIVE_BADGE_PATTERN =
  /^(?:(?:byok|api\s*keys?|status)\s*[:：\-–—]\s*)?(?:active|aktiv|activ[aeo]|actif|aktif|attiv[ao]|ativ[ao]|etkin|активен|активна|активно|đang\s+hoạt\s+động|hoạt\s+động|(?:đang|đã)\s+kích\s+hoạt|有効|アクティブ|활성|ใช้งานอยู่|使用中|可用|已启用|已啟用)(?:\s*(?:[:：\-–—·•]|\([^)]*\)|（[^）]*）).*)?$/iu;

export function normalizeHostLabel(text: string | null | undefined): string {
  if (typeof text !== 'string') return '';
  return text
    .normalize('NFC')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/i\u0307/g, 'i');
}

export function matchesHostLabel(kind: HostLabelKind, text: string | null | undefined): boolean {
  const normalized = normalizeHostLabel(text);
  if (!normalized) return false;
  const aliases = HOST_LABEL_MAP.get(kind);
  return aliases ? aliases.includes(normalized) : false;
}

export function matchesHostLabelPrefix(kind: HostLabelKind, text: string | null | undefined): boolean {
  const normalized = normalizeHostLabel(text);
  if (!normalized) return false;
  const aliases = HOST_LABEL_MAP.get(kind);
  if (!aliases) return false;
  for (const alias of aliases) {
    if (normalized === alias) return true;
    if (!normalized.startsWith(alias)) continue;
    const boundary = normalized.charAt(alias.length);
    if (
      boundary === ' ' ||
      boundary === ':' ||
      boundary === '：' ||
      boundary === ',' ||
      boundary === '、' ||
      boundary === '-' ||
      boundary === '–' ||
      boundary === '—' ||
      boundary === '(' ||
      boundary === '（'
    ) {
      return true;
    }
  }
  return false;
}

export function hasHostMcpEvidence(text: string | null | undefined): boolean {
  const normalized = normalizeHostLabel(text);
  if (!normalized) return false;
  return /(?:^|[^a-z0-9])mcp(?:$|[^a-z0-9])/i.test(normalized) || normalized.includes('model context protocol');
}

export function isHostByokBadgeActive(text: string | null | undefined): boolean {
  const normalized = normalizeHostLabel(text);
  if (!normalized) return false;
  if (BYOK_INACTIVE_PATTERN.test(normalized)) return false;
  return BYOK_ACTIVE_BADGE_PATTERN.test(normalized);
}

export function isHostEffortWord(text: string | null | undefined): boolean {
  const normalized = normalizeHostLabel(text);
  return Boolean(normalized && EFFORT_WORD_SET.has(normalized));
}

export function stripTrailingHostEffort(text: string | null | undefined): string {
  if (typeof text !== 'string') return '';
  const cleaned = text
    .normalize('NFC')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (EFFORT_WORD_SET.has(normalizeHostLabel(cleaned))) return cleaned;
  const parts = cleaned.split(' ');
  if (parts.length < 2) return cleaned;
  const maxWords = Math.min(MAX_EFFORT_WORD_TOKENS, parts.length - 1);
  for (let count = maxWords; count >= 1; count--) {
    const tail = parts.slice(parts.length - count).join(' ');
    if (EFFORT_WORD_SET.has(normalizeHostLabel(tail))) {
      return parts
        .slice(0, parts.length - count)
        .join(' ')
        .trim();
    }
  }
  return cleaned;
}

export function isHostBadgeWord(text: string | null | undefined): boolean {
  const normalized = normalizeHostLabel(text);
  if (!normalized) return false;
  return matchesHostLabel('badgeNew', normalized) || EXTRA_BADGE_WORD_SET.has(normalized);
}

export function containsHostNewBadgeWord(text: string | null | undefined): boolean {
  const normalized = normalizeHostLabel(text);
  if (!normalized) return false;
  return NEW_BADGE_LATIN_RE.test(normalized) || NEW_BADGE_ISOLATED_RE.test(normalized);
}

export function isHostActionMenuLabel(text: string | null | undefined): boolean {
  return matchesHostLabel('viewUsage', text) || matchesHostLabel('manageApiKey', text);
}

export function isHostFooterAgentLabel(text: string | null | undefined): boolean {
  return matchesHostLabel('mainAgent', text) || matchesHostLabel('subagent', text);
}

export function isHostRoleMenuLabel(text: string | null | undefined): boolean {
  const normalized = normalizeHostLabel(text);
  if (!normalized) return false;
  return ROLE_MENU_ALIASES.includes(normalized);
}

export function isHostNonModelMenuLabel(text: string | null | undefined): boolean {
  return isHostRoleMenuLabel(text) || isHostActionMenuLabel(text);
}

function hasRoleAliasPrefix(text: string | null | undefined, aliases: readonly string[]): boolean {
  if (typeof text !== 'string') return false;
  const cleaned = text
    .normalize('NFC')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return false;
  const normalized = normalizeHostLabel(cleaned);
  for (const alias of aliases) {
    if (normalized === alias) return true;
    if (!normalized.startsWith(alias)) continue;
    const nextChar = cleaned.charAt(alias.length);
    if (!nextChar) return true;
    if (PREFIX_BOUNDARY_CHARS.has(nextChar)) return true;
    if (/[\p{Lu}\p{Nd}]/u.test(nextChar) || CASELESS_SCRIPT_CHAR_RE.test(nextChar)) return true;
    if (CASELESS_SCRIPT_END_RE.test(alias)) return true;
  }
  return false;
}

export function hasHostFooterAgentPrefix(text: string | null | undefined): boolean {
  return hasRoleAliasPrefix(text, FOOTER_AGENT_ALIASES);
}

export function hasHostRoleSubmenuPrefix(text: string | null | undefined): boolean {
  return hasRoleAliasPrefix(text, ROLE_MENU_ALIASES);
}
