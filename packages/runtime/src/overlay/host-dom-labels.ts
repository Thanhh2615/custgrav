/** Host-side Antigravity DOM label normalization and 15-locale recognition (Antigravity 2.41.1+). */

export type HostLabelKind =
  | 'settings'
  | 'modelsUsage'
  | 'mcpServers'
  | 'refresh'
  | 'refreshQuota'
  | 'orchestratorModel'
  | 'executorModel'
  | 'viewUsage'
  | 'thinkingEffort'
  | 'modelUsage'
  | 'model';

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
      'модели и использование',
      'โมเดลและการใช้งาน',
      'modeller ve kullanım',
      '模型与用量',
      '模型與用量',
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
      'aktualisieren',
      'actualizar',
      'actualiser',
      'segarkan',
      'perbarui',
      'aggiorna',
      '更新',
      '새로고침',
      'atualizar',
      'обновить',
      'รีเฟรช',
      'yenile',
      '刷新',
      '重新整理',
    ],
  ],
  [
    'refreshQuota',
    [
      'refresh quota',
      'refresh quota and credit data',
      'refresh plan and quota',
      'làm mới quota',
      'làm mới dữ liệu quota và credit',
      'làm mới dữ liệu hạn mức và tín dụng',
      'daten zu kontingent und credits aktualisieren',
      'actualizar datos de cuota y créditos',
      'actualiser les données de quota et de crédits',
      'segarkan data kuota dan kredit',
      'aggiorna i dati su quota e crediti',
      '割り当てとクレジットのデータを更新',
      '할당량 및 크레딧 데이터 새로고침',
      'atualizar dados de cota e créditos',
      'обновить данные о квоте и ии-бонусах',
      'รีเฟรชข้อมูลโควต้าและเครดิต',
      'kota ve kredi verilerini yenile',
      '刷新配额和 ai 点数数据',
      '重新整理配額和點數資料',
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
      'посмотреть использование',
      'ดูการใช้งาน',
      'kullanımı görüntüle',
      '查看用量',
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
      'использование',
      'การใช้งาน',
      'kullanım',
      '用量',
    ],
  ],
  ['model', ['model', 'mô hình', 'modell', 'modelo', 'modèle', 'modello', 'モデル', '모델', 'модель', 'โมเดล', '模型']],
]);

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
