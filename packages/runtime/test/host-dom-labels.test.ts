import { describe, expect, it } from 'vitest';
import {
  containsHostNewBadgeWord,
  hasHostFooterAgentPrefix,
  hasHostMcpEvidence,
  hasHostRoleSubmenuPrefix,
  isHostActionMenuLabel,
  isHostBadgeWord,
  isHostEffortWord,
  isHostFooterAgentLabel,
  isHostNonModelMenuLabel,
  isHostRoleMenuLabel,
  matchesHostLabel,
  matchesHostLabelPrefix,
  stripTrailingHostEffort,
} from '../src/overlay/host-dom-labels';

describe('host-dom-labels Antigravity 2.42.0 16-locale compatibility', () => {
  it('recognizes plural 2.41.3/2.42.0 refreshQuota and refresh labels across 16 locales', () => {
    expect(matchesHostLabel('refreshQuota', 'Refresh quota and credits data')).toBe(true);
    expect(matchesHostLabelPrefix('refreshQuota', 'Refresh quota and credits data')).toBe(true);
    expect(matchesHostLabel('refreshQuota', 'Refresh quota and credit data')).toBe(true);
    expect(matchesHostLabel('refreshQuota', 'Làm mới dữ liệu hạn mức và tín dụng')).toBe(true);
    for (const label of [
      'Refresh plan and quota',
      'Làm mới gói và hạn mức',
      'Tarif und Kontingent aktualisieren',
      'Actualizar plan y cuota',
      'Actualiser le forfait et le quota',
      'Segarkan paket dan kuota',
      'Aggiorna piano e quota',
      'プランと割り当てを更新',
      '요금제 및 할당량 새로고침',
      'Atualizar plano e cota',
      'Odśwież pakiet i przydział',
      'Обновить тариф и квоту',
      'รีเฟรชแพ็กเกจและโควต้า',
      'Planı ve kotayı yenile',
      '刷新方案和配额',
      '重新整理方案與配額',
    ]) {
      expect(matchesHostLabel('refreshQuota', label)).toBe(true);
      expect(matchesHostLabelPrefix('refreshQuota', `${label} suffix`)).toBe(true);
    }
    for (const label of [
      'Refresh models',
      'Làm mới mô hình',
      'Modelle aktualisieren',
      'Actualizar modelos',
      'Actualiser les modèles',
      'Segarkan model',
      'Aggiorna i modelli',
      'モデルを更新',
      '모델 새로고침',
      'Atualizar modelos',
      'Odśwież modele',
      'Обновить модели',
      'รีเฟรชโมเดล',
      'Modelleri yenile',
      '刷新模型',
      '重新整理模型',
    ]) {
      expect(matchesHostLabel('refresh', label)).toBe(true);
      expect(matchesHostLabelPrefix('refresh', label)).toBe(true);
    }
    expect(matchesHostLabel('refresh', 'Odśwież')).toBe(true);
    expect(matchesHostLabel('refreshQuota', 'Gemini 4 Pro')).toBe(false);
    expect(matchesHostLabel('refresh', 'Gemini 4 Pro')).toBe(false);
  });

  it('recognizes 16-locale Manage API Key and View usage as host action menu labels', () => {
    const manageApiKeyLabels = [
      'API-Schlüssel verwalten',
      'Manage API Key',
      'Gestionar clave de API',
      "Gérer la clé d'API",
      'Gérer la clé d’API',
      'Kelola Kunci API',
      'Gestisci chiave API',
      'API キーの管理',
      'API 키 관리',
      'Gerenciar chave de API',
      'Zarządzaj kluczem API',
      'Управление ключом API',
      'จัดการคีย์ API',
      'API anahtarını yönet',
      'Quản lý khoá API',
      'Quản lý khóa API',
      '管理 API 密钥',
      '管理 API 金鑰',
    ];
    for (const label of manageApiKeyLabels) {
      expect(matchesHostLabel('manageApiKey', label)).toBe(true);
      expect(isHostActionMenuLabel(label)).toBe(true);
      expect(isHostNonModelMenuLabel(label)).toBe(true);
      expect(isHostRoleMenuLabel(label)).toBe(false);
    }

    expect(isHostActionMenuLabel('View usage')).toBe(true);
    expect(isHostActionMenuLabel('Xem mức sử dụng')).toBe(true);
    expect(isHostActionMenuLabel('Zobacz wykorzystanie')).toBe(true);
    expect(isHostActionMenuLabel('Gemini 4 Pro')).toBe(false);
  });

  it('recognizes and strips 16-locale effort words without corrupting model names', () => {
    const effortWords = [
      'Minimal',
      'Low',
      'Medium',
      'High',
      'Extra High',
      'Extra',
      'XHigh',
      'Max',
      'Ultra',
      'Off',
      'None',
      'Niedrig',
      'Mittel',
      'Hoch',
      'Maximal',
      'Bajo',
      'Medio',
      'Alto',
      'Máximo',
      'Faible',
      'Moyen',
      'Élevé',
      'Très élevé',
      'Rendah',
      'Sedang',
      'Tinggi',
      'Ekstra',
      'Maks',
      'Basso',
      '低',
      '中',
      '高',
      '超高',
      '最大',
      '낮음',
      '보통',
      '높음',
      '매우 높음',
      '최대',
      'Baixo',
      'Médio',
      'Низкий',
      'Средний',
      'Высокий',
      'Сверхвысокий',
      'Макс.',
      'ต่ำ',
      'ปานกลาง',
      'สูง',
      'สูงพิเศษ',
      'สูงสุด',
      'Düşük',
      'Orta',
      'Yüksek',
      'Maks.',
      'Thấp',
      'Trung bình',
      'Cao',
      'Rất cao',
      'Tối đa',
      '极高',
      '最高',
      '特高',
      'Keine',
      'Ninguno',
      'Aucun',
      'Aucune',
      'Tidak ada',
      'Nessuno',
      'なし',
      '없음',
      'Nenhum',
      'Brak',
      'Niski',
      'Średni',
      'Wysoki',
      'Bardzo wysoki',
      'Maksymalny',
      'Нет',
      'ไม่มี',
      'Hiçbiri',
      'Yok',
      'Không có',
      '无',
      '無',
    ];
    for (const word of effortWords) {
      expect(isHostEffortWord(word)).toBe(true);
    }

    expect(isHostEffortWord('Gemini 4 Pro')).toBe(false);
    expect(isHostEffortWord('Qwen3-Max')).toBe(false);

    expect(stripTrailingHostEffort('Gemini 4 Neon Extra High')).toBe('Gemini 4 Neon');
    expect(stripTrailingHostEffort('Gemini 4 Neon Trung bình')).toBe('Gemini 4 Neon');
    expect(stripTrailingHostEffort('Gemini 4 Neon Rất cao')).toBe('Gemini 4 Neon');
    expect(stripTrailingHostEffort('Gemini 4 Neon Tối đa')).toBe('Gemini 4 Neon');
    expect(stripTrailingHostEffort('Claude Opus 4.6 Très élevé')).toBe('Claude Opus 4.6');
    expect(stripTrailingHostEffort('Claude Opus 4.6 매우 높음')).toBe('Claude Opus 4.6');
    expect(stripTrailingHostEffort('Gemini 4 Neon Макс.')).toBe('Gemini 4 Neon');
    expect(stripTrailingHostEffort('Gemini 4 Neon 高')).toBe('Gemini 4 Neon');
    expect(stripTrailingHostEffort('Gemini 4 Neon Brak')).toBe('Gemini 4 Neon');
    expect(stripTrailingHostEffort('Gemini 4 Neon Bardzo wysoki')).toBe('Gemini 4 Neon');
    expect(stripTrailingHostEffort('Gemini 4 Neon Không có')).toBe('Gemini 4 Neon');
    expect(stripTrailingHostEffort('Gemini 4 Neon Keine')).toBe('Gemini 4 Neon');

    // Negative guards: never corrupt hyphenated/normal model names or reduce single-word text to empty
    expect(stripTrailingHostEffort('Qwen3-Max')).toBe('Qwen3-Max');
    expect(stripTrailingHostEffort('Gemini 4 Pro')).toBe('Gemini 4 Pro');
    expect(stripTrailingHostEffort('Claude Opus 4.6')).toBe('Claude Opus 4.6');
    expect(stripTrailingHostEffort('High')).toBe('High');
  });

  it('recognizes 16-locale New badge words and keeps containsHostNewBadgeWord strict', () => {
    const newBadges = [
      'Neu',
      'New',
      'Nuevo',
      'Nouveau',
      'Baru',
      'Novità',
      '新着',
      '신규',
      'Novo',
      'Новинка',
      'ใหม่',
      'Yeni',
      'Mới',
      '新',
      '全新',
      'Nuova',
      '新機能',
      '新規作成',
      '새로 만들기',
      'Nowość',
      'Nowa',
      'Создать',
      '新功能',
      '新建',
      '新增',
    ];
    for (const badge of newBadges) {
      expect(isHostBadgeWord(badge)).toBe(true);
      expect(containsHostNewBadgeWord(badge)).toBe(true);
      expect(containsHostNewBadgeWord(`Gemini 4 (${badge})`)).toBe(true);
    }

    expect(isHostBadgeWord('Beta')).toBe(true);
    expect(isHostBadgeWord('Preview')).toBe(true);
    expect(isHostBadgeWord('Pro')).toBe(true);
    expect(isHostBadgeWord('Free')).toBe(true);

    expect(containsHostNewBadgeWord('Gemini 4 Pro')).toBe(false);
    expect(containsHostNewBadgeWord('Gemini 4 Preview')).toBe(false);
    expect(containsHostNewBadgeWord('Renewed Model')).toBe(false);
    expect(containsHostNewBadgeWord('NeueModel')).toBe(false);
    expect(containsHostNewBadgeWord('Nowak Model')).toBe(false);
    expect(containsHostNewBadgeWord('Nuovamente')).toBe(false);
  });

  it('recognizes 16-locale Main Agent, Subagent, Orchestrator, and Executor labels and prefixes', () => {
    const mainAgentLabels = [
      'Hauptagent',
      'Main Agent',
      'Agente principal',
      'Agent principal',
      'Agen Utama',
      'Agente principale',
      'メイン エージェント',
      '메인 에이전트',
      'Główny agent',
      'Основной агент',
      'Agent หลัก',
      'Ana ajan',
      'Tác nhân chính',
      '主智能体',
      '主要代理',
    ];
    const subagentLabels = [
      'Sub-KI-Agent',
      'Subagent',
      'Subagente',
      'Sous-agent',
      'Sub-agen',
      'サブエージェント',
      '하위 에이전트',
      'Podagent',
      'Субагент',
      'Agent ย่อย',
      'Alt ajan',
      'Tác nhân phụ',
      '子智能体',
      '子代理',
      '子代理程式',
    ];

    for (const label of [...mainAgentLabels, ...subagentLabels]) {
      expect(isHostFooterAgentLabel(label)).toBe(true);
      expect(isHostRoleMenuLabel(label)).toBe(true);
      expect(isHostNonModelMenuLabel(label)).toBe(true);
      expect(hasHostFooterAgentPrefix(`${label} Gemini 4`)).toBe(true);
      expect(hasHostFooterAgentPrefix(`${label}Gemini 4`)).toBe(true);
      expect(hasHostRoleSubmenuPrefix(`${label} Gemini 4`)).toBe(true);
      expect(hasHostRoleSubmenuPrefix(`${label}Gemini 4`)).toBe(true);
    }

    expect(isHostRoleMenuLabel('Orchestrator')).toBe(true);
    expect(isHostRoleMenuLabel('Executor')).toBe(true);
    expect(isHostFooterAgentLabel('Orchestrator')).toBe(false);
    expect(hasHostRoleSubmenuPrefix('OrchestratorGemini 4 Neon')).toBe(true);
    expect(hasHostRoleSubmenuPrefix('Executor Claude Opus')).toBe(true);

    expect(isHostRoleMenuLabel('Gemini 4 Pro')).toBe(false);
    expect(hasHostRoleSubmenuPrefix('Mainstream Model')).toBe(false);
    expect(hasHostFooterAgentPrefix('Subagents-v2')).toBe(false);

    // Thai caseless script and mixed-script unspaced DOM concatenations
    expect(hasHostFooterAgentPrefix('Agent หลักค่าเริ่มต้น')).toBe(true);
    expect(hasHostFooterAgentPrefix('Agent ย่อยค่าเริ่มต้น')).toBe(true);
    expect(hasHostRoleSubmenuPrefix('Agent หลักค่าเริ่มต้น')).toBe(true);
    expect(hasHostFooterAgentPrefix('Main Agent默认')).toBe(true);
    expect(hasHostRoleSubmenuPrefix('Main Agent默认')).toBe(true);
  });

  it('recognizes 2.42.0 Polish labels across settings, models, actions, and MCP evidence', () => {
    expect(matchesHostLabel('settings', 'Ustawienia')).toBe(true);
    expect(matchesHostLabel('modelsUsage', 'Modele i wykorzystanie')).toBe(true);
    expect(matchesHostLabel('mcpServers', 'Serwery MCP')).toBe(true);
    expect(hasHostMcpEvidence('Serwery MCP')).toBe(true);
    expect(matchesHostLabel('orchestratorModel', 'Model Orkiestratora')).toBe(true);
    expect(matchesHostLabel('executorModel', 'Model wykonawcy')).toBe(true);
    expect(matchesHostLabel('viewUsage', 'Zobacz wykorzystanie')).toBe(true);
    expect(matchesHostLabel('manageApiKey', 'Zarządzaj kluczem API')).toBe(true);
    expect(matchesHostLabel('thinkingEffort', 'Nakład rozumowania')).toBe(true);
    expect(matchesHostLabel('modelUsage', 'Wykorzystanie')).toBe(true);
    expect(matchesHostLabel('orchestratorModel', 'Gemini 5 Pro')).toBe(false);
    expect(matchesHostLabel('settings', 'Gemini 5 Pro')).toBe(false);
  });

  it('recognizes 2.43.0 split Models tab heading across 16 locales', () => {
    const modelsTabLabels = [
      'Models',
      'Model',
      'Mô hình',
      'Modelle',
      'Modell',
      'Modelos',
      'Modelo',
      'Modèles',
      'Modèle',
      'Modelli',
      'Modello',
      'モデル',
      '모델',
      'Modele',
      'Модели',
      'Модель',
      'โมเดล',
      'Modeller',
      '模型',
    ];
    for (const label of modelsTabLabels) {
      expect(matchesHostLabel('models', label)).toBe(true);
    }
    expect(matchesHostLabel('models', 'Models & Usage')).toBe(false);
    expect(matchesHostLabel('models', 'Mô hình & Mức sử dụng')).toBe(false);
    expect(matchesHostLabel('models', 'Model Selection')).toBe(false);
    expect(matchesHostLabel('models', 'Model Orchestrator')).toBe(false);
    expect(matchesHostLabel('models', 'Orchestrator Settings')).toBe(false);
    expect(matchesHostLabel('models', 'Gemini 4 Pro')).toBe(false);
  });
});
