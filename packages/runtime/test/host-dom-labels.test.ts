import { describe, expect, it } from 'vitest';
import {
  containsHostNewBadgeWord,
  hasHostFooterAgentPrefix,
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

describe('host-dom-labels Antigravity 2.41.3 15-locale compatibility', () => {
  it('recognizes both plural 2.41.3 English refreshQuota and legacy singular labels', () => {
    expect(matchesHostLabel('refreshQuota', 'Refresh quota and credits data')).toBe(true);
    expect(matchesHostLabelPrefix('refreshQuota', 'Refresh quota and credits data')).toBe(true);
    expect(matchesHostLabel('refreshQuota', 'Refresh quota and credit data')).toBe(true);
    expect(matchesHostLabel('refreshQuota', 'Làm mới dữ liệu hạn mức và tín dụng')).toBe(true);
    expect(matchesHostLabel('refreshQuota', 'Gemini 4 Pro')).toBe(false);
  });

  it('recognizes 15-locale Manage API Key and View usage as host action menu labels', () => {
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
    expect(isHostActionMenuLabel('Gemini 4 Pro')).toBe(false);
  });

  it('recognizes and strips 15-locale effort words without corrupting model names', () => {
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

    // Negative guards: never corrupt hyphenated/normal model names or reduce single-word text to empty
    expect(stripTrailingHostEffort('Qwen3-Max')).toBe('Qwen3-Max');
    expect(stripTrailingHostEffort('Gemini 4 Pro')).toBe('Gemini 4 Pro');
    expect(stripTrailingHostEffort('Claude Opus 4.6')).toBe('Claude Opus 4.6');
    expect(stripTrailingHostEffort('High')).toBe('High');
  });

  it('recognizes 15-locale New badge words and keeps containsHostNewBadgeWord strict', () => {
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
  });

  it('recognizes 15-locale Main Agent, Subagent, Orchestrator, and Executor labels and prefixes', () => {
    const mainAgentLabels = [
      'Hauptagent',
      'Main Agent',
      'Agente principal',
      'Agent principal',
      'Agen Utama',
      'Agente principale',
      'メイン エージェント',
      '메인 에이전트',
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
});
