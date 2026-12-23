import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  QrCode,
  ScanLine,
  Play,
  Pause,
  Square,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Lock,
  Unlock,
  Users,
  Download,
  Upload,
  FileSpreadsheet,
  FileText,
  Plus,
  Trash2,
  RefreshCw,
  Clock,
  ShieldCheck,
  Layers,
  Link2,
  Copy,
  Check,
  Camera,
  LogOut,
  ChevronRight,
  ChevronDown,
  Activity,
} from 'lucide-react';

// ============================================================================
// CONSTANTS & STORAGE KEYS
// ============================================================================
const STORAGE_KEY = 'cnc_workflow_suite_v1';
const CHANNEL_NAME = 'cnc_workflow_suite_channel';
const SHIFT_MINUTES = 480; // 8 hours

const IDLE_REASONS = [
  { code: 'TOOL_CHANGE', label: 'Tool Change / Insert Change' },
  { code: 'SETTING_FIXTURE', label: 'Setting / Fixture / Offset' },
  { code: 'MATERIAL_WAIT', label: 'Material / PO / Drawing Wait' },
  { code: 'POWER_AIR', label: 'Power / Air / Coolant Issue' },
  { code: 'MAINTENANCE', label: 'Machine Breakdown / Maintenance' },
  { code: 'INSPECTION', label: 'Quality / Gauge Inspection' },
  { code: 'BREAK_PERSONAL', label: 'Tea / Restroom / Personal' },
  { code: 'OTHER', label: 'Other Shop-Floor Delay' },
];

const DEFAULT_USERS = [
  { id: 'u-admin', name: 'Admin', role: 'admin', pin: '9999', active: true },
  { id: 'u-planner', name: 'Planner 1', role: 'planner', pin: '1111', active: true },
  { id: 'u-op1', name: 'Operator 1 (VMC)', role: 'operator', pin: '2222', active: true },
  { id: 'u-op2', name: 'Operator 2 (VTL)', role: 'operator', pin: '2223', active: true },
  { id: 'u-sup', name: 'Supervisor 1', role: 'supervisor', pin: '3333', active: true },
];

const DEFAULT_WOS = [
  {
    woNumber: 'WO-2026-101',
    poNumber: 'PO-8841',
    dcNumber: 'DC-409',
    customer: 'Apex Hydraulics',
    partNumber: 'HYD-FLG-25',
    material: 'EN8 / C45',
    dueDate: '2026-12-28',
    targetQty: 50,
    createdAt: '2026-12-24T01:00:00.000Z',
    operations: [
      { opCode: 'OP10', name: 'Facing & OD Turning', cycleTimeSec: 180, setupTimeMin: 20, approvedGood: 0, approvedScrap: 0, pendingGood: 0, pendingScrap: 0 },
      { opCode: 'OP20', name: 'Bore & M24 Thread Mill', cycleTimeSec: 240, setupTimeMin: 25, approvedGood: 0, approvedScrap: 0, pendingGood: 0, pendingScrap: 0 },
      { opCode: 'OP30', name: '4-Axis PCD Drilling & Deburr', cycleTimeSec: 150, setupTimeMin: 15, approvedGood: 0, approvedScrap: 0, pendingGood: 0, pendingScrap: 0 },
    ],
  },
];

const INITIAL_STATE = {
  users: DEFAULT_USERS,
  workOrders: DEFAULT_WOS,
  submissions: [], // Operator -> Supervisor approval queue
  skipRequests: [], // Supervisor skip override requests
  shiftLogs: [], // Idle / shift reconciliation logs
};

// ============================================================================
// HELPERS: URL APP MODE, FORMATTERS, ZERO-DEP PDF & EXCEL EXPORT
// ============================================================================
function getAppMode() {
  try {
    const params = new URLSearchParams(window.location.search);
    const q = (params.get('app') || '').toLowerCase();
    if (['wo', 'op', 'sup'].includes(q)) return q;
    const hash = (window.location.hash || '').toLowerCase();
    if (hash.includes('/wo')) return 'wo';
    if (hash.includes('/op')) return 'op';
    if (hash.includes('/sup')) return 'sup';
  } catch {
    // ignore
  }
  return 'hub';
}

function formatSec(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function downloadFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Minimal ASCII-safe PDF generator (zero external dependencies)
function buildSimplePdf(title, lines) {
  const esc = (s) =>
    String(s || '')
      .replace(/[^\x20-\x7E]/g, '?')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');

  const stream = [
    'BT',
    '/F1 16 Tf',
    '40 790 Td',
    `(${esc(title)}) Tj`,
    '/F1 10 Tf',
    '0 -24 Td',
    ...lines.slice(0, 48).map((l) => `(${esc(l)}) Tj 0 -14 Td`),
    'ET',
  ].join('\n');

  const body =
    `1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n` +
    `2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n` +
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n` +
    `4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n` +
    `5 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj\n`;

  const header = '%PDF-1.4\n';
  const xrefOffset = header.length + body.length;
  const trailer =
    `xref\n0 6\n0000000000 65535 f \n` +
    `0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000241 00000 n \n0000000312 00000 n \n` +
    `trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return new Blob([header + body + trailer], { type: 'application/pdf' });
}
export default App;

