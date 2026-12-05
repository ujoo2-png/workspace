// 경력기술서 버전·지원 현황 순수 로직 (v7.39.0) — 화면/DB 없이 Node 테스트 가능. window.StatementVersions.
// 원칙: 저장한 버전은 바뀌지 않는다(수정 = 새 버전), 삭제 = deleted_at 표시(복원 가능), 임시저장 = 문서의 draft_text 한 칸(덮어쓰기).
(function () {
  const STATUS = { writing: '작성중', submitted: '제출완료', interview: '면접/전형중', closed: '종료' };
  const live = (versions) => (versions || []).filter((v) => !v.deleted_at).slice().sort((a, b) => a.version_no - b.version_no);

  /** 최초(가장 작은 번호)·최신(가장 큰 번호) 버전 — 삭제 표시된 버전은 제외. */
  function firstLatest(versions) { const l = live(versions); return { first: l[0] || null, latest: l[l.length - 1] || null, count: l.length }; }
  function nextVersionNo(versions) { return (versions || []).reduce((m, v) => Math.max(m, v.version_no || 0), 0) + 1; } // 삭제된 번호도 재사용하지 않는다

  const dayDiff = (a, b) => Math.round((new Date(`${b}T00:00:00`) - new Date(`${a}T00:00:00`)) / 86400000);
  /** 마감일 강조 수준: overdue(지남)/today/urgent(3일 이내)/soon(7일 이내)/ok/none */
  function deadlineInfo(deadline, today, status) {
    if (!deadline) return { dDay: null, level: 'none', label: '-' };
    const d = dayDiff(today, deadline);
    const closed = status === 'submitted' || status === 'closed' || status === 'interview';
    const level = closed ? 'done' : d < 0 ? 'overdue' : d === 0 ? 'today' : d <= 3 ? 'urgent' : d <= 7 ? 'soon' : 'ok';
    return { dDay: d, level, label: d === 0 ? 'D-DAY' : d > 0 ? `D-${d}` : `D+${-d}` };
  }

  /** 지원 현황 한 줄 요약 */
  function summarize(stmt, versions, today) {
    const mine = (versions || []).filter((v) => v.statement_id === stmt.id);
    const { first, latest, count } = firstLatest(mine);
    return {
      id: stmt.id, company: stmt.company_name || '', position: stmt.position_title || '', title: stmt.title || '',
      deadline: stmt.deadline || '', status: stmt.status || 'writing', kind: stmt.kind || 'application',
      createdAt: stmt.created_at || '', updatedAt: stmt.updated_at || stmt.created_at || '',
      firstNo: first ? first.version_no : 0, latestNo: latest ? latest.version_no : 0, versionCount: count,
      hasDraft: !!(stmt.draft_text && (!latest || stmt.draft_text !== latest.body)),
      score: latest && latest.match_score && typeof latest.match_score.score === 'number' ? latest.match_score.score : null,
      dl: deadlineInfo(stmt.deadline, today, stmt.status),
    };
  }

  const SORTS = {
    deadline: { label: '마감일', cmp: (a, b) => (!a.deadline ? 1 : !b.deadline ? -1 : a.deadline.localeCompare(b.deadline)) },
    company: { label: '회사명', cmp: (a, b) => a.company.localeCompare(b.company, 'ko') },
    position: { label: '지원 직무', cmp: (a, b) => a.position.localeCompare(b.position, 'ko') },
    createdAt: { label: '최초 작성일', cmp: (a, b) => a.createdAt.localeCompare(b.createdAt) },
    updatedAt: { label: '최종 수정일', cmp: (a, b) => a.updatedAt.localeCompare(b.updatedAt) },
    latestNo: { label: '최신 버전', cmp: (a, b) => a.latestNo - b.latestNo },
    score: { label: '매칭도', cmp: (a, b) => (a.score == null ? -1 : a.score) - (b.score == null ? -1 : b.score) },
    status: { label: '상태', cmp: (a, b) => Object.keys(STATUS).indexOf(a.status) - Object.keys(STATUS).indexOf(b.status) },
  };
  /** 정렬: 마감일은 비어 있는 건을 항상 맨 뒤로(오름/내림 공통). 같으면 회사명 순으로 안정 정렬. */
  function sortRows(rows, key, dir = 'asc') {
    const def = SORTS[key] || SORTS.deadline;
    const sign = dir === 'desc' ? -1 : 1;
    return rows.slice().sort((a, b) => {
      if (key === 'deadline' && (!a.deadline || !b.deadline)) return def.cmp(a, b);
      return sign * def.cmp(a, b) || a.company.localeCompare(b.company, 'ko');
    });
  }

  /** 줄 단위 비교(LCS). 반환: [{t:'same'|'add'|'del', text}] */
  function diffLines(a, b) {
    const A = String(a || '').split('\n'); const B = String(b || '').split('\n');
    const n = A.length; const m = B.length;
    const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = []; let i = 0; let j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { out.push({ t: 'same', text: A[i] }); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) out.push({ t: 'del', text: A[i++] });
      else out.push({ t: 'add', text: B[j++] });
    }
    while (i < n) out.push({ t: 'del', text: A[i++] });
    while (j < m) out.push({ t: 'add', text: B[j++] });
    return out;
  }

  /** 경력 탭 기록이 기준본 최신 저장 이후에 바뀌었는지(기준본 갱신 필요 안내용). rows: updated_at/created_at 이 있는 경력 관련 행들 */
  function baseIsStale(careerRows, baseLatest) {
    if (!baseLatest) return false;
    const t = baseLatest.created_at || '';
    return (careerRows || []).some((r) => String(r.updated_at || r.created_at || '') > t);
  }

  /** Claude(구독)에 붙여 넣을 프롬프트. 없는 경험을 만들지 않도록 규칙을 명시한다. */
  function buildAiPrompt({ company, position, jdText, statementText, missing = [], evidence = [], mode = 'polish' }) {
    const miss = missing.length ? missing.map((m) => `- ${m.term} (${m.kind === 'add' ? '내 경력 기록에 근거 있음' : m.kind === 'reword' ? '표현만 다름' : '근거 없음 — 쓰지 말 것'})`).join('\n') : '- (없음)';
    const ev = evidence.length ? evidence.map((e) => `- [${e.source}] ${e.sentence}`).join('\n') : '- (없음)';
    return [
      `당신은 한국 채용 문서를 다듬는 편집자입니다. 아래 "내 경력기술서"를 "채용 공고"에 맞게 ${mode === 'write' ? '새로 작성' : '다듬어'} 주세요.`,
      '',
      '[반드시 지킬 규칙]',
      '1. 내 경력기술서와 "내 경력 근거"에 없는 경험·수치·기술·자격을 절대 만들어 쓰지 마세요. 근거가 없는 항목은 쓰지 말고 마지막에 "보완 필요"로만 나열하세요.',
      '2. 사실(회사명, 기간, 직책, 수치)은 바꾸지 마세요. 표현, 순서, 강조만 공고에 맞게 조정하세요.',
      '3. 성과는 수치·결과 중심의 간결한 문장으로, 항목은 "•"로 시작하는 불릿으로 쓰세요.',
      '4. 출력은 경력기술서 본문만 주세요(설명·머리말 없이). 마지막에 "보완 필요:" 한 줄만 덧붙이세요.',
      '',
      `[지원] ${company || '(회사명)'} / ${position || '(직무)'}`,
      '',
      '[채용 공고]',
      jdText || '(공고 없음)',
      '',
      '[내 경력기술서]',
      statementText || '(비어 있음)',
      '',
      '[공고 대비 부족하거나 표현이 다른 항목]',
      miss,
      '',
      '[내 경력 근거(기술서에 반영해도 되는 사실)]',
      ev,
    ].join('\n');
  }

  // ---------- docx (현재 작성본 → .docx) ----------
  const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  /** 본문 줄 → w:p. "■ " 로 시작하면 굵게, "•"/"-" 불릿은 들여쓰기. */
  function docxBodyXml(title, text) {
    const p = (runs, ppr = '') => `<w:p>${ppr}${runs}</w:p>`;
    const run = (t, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${xmlEsc(t)}</w:t></w:r>`;
    const out = [];
    if (title) out.push(p(run(title, '<w:b/><w:sz w:val="32"/>'), '<w:pPr><w:spacing w:after="240"/></w:pPr>'));
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.replace(/\s+$/, '');
      if (!line.trim()) { out.push(p('')); continue; }
      if (/^■/.test(line)) out.push(p(run(line, '<w:b/><w:sz w:val="26"/>'), '<w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr>'));
      else if (/^\s*[•·\-*]\s+/.test(line)) out.push(p(run(line.replace(/^\s*[•·\-*]\s+/, '• ')), '<w:pPr><w:ind w:left="360" w:hanging="200"/></w:pPr>'));
      else out.push(p(run(line)));
    }
    return out.join('');
  }
  function docxDocumentXml(title, text) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
      + docxBodyXml(title, text) + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>';
  }
  const DOCX_PARTS = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'word/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Malgun Gothic" w:hAnsi="Malgun Gothic" w:eastAsia="맑은 고딕" w:cs="Malgun Gothic"/><w:sz w:val="21"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="60" w:line="320" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>',
  };
  /** JSZip 인스턴스 생성기를 받아 .docx Blob 을 만든다(JSZip 은 호출 측이 지연 로드). */
  async function buildDocx(JSZipCtor, title, text) {
    const zip = new JSZipCtor();
    for (const [name, xml] of Object.entries(DOCX_PARTS)) zip.file(name, xml);
    zip.file('word/document.xml', docxDocumentXml(title, text));
    return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  function docxFileName(company, position, versionNo, today) {
    const base = [company, position].filter(Boolean).join('_') || '경력기술서';
    return `경력기술서_${base}${versionNo ? `_v${versionNo}` : ''}_${String(today || '').replace(/-/g, '')}.docx`.replace(/[\\/:*?"<>|]/g, '');
  }

  const api = { STATUS, SORTS, firstLatest, nextVersionNo, deadlineInfo, summarize, sortRows, diffLines, baseIsStale, buildAiPrompt, docxDocumentXml, buildDocx, docxFileName, live };
  if (typeof window !== 'undefined') window.StatementVersions = api;
})();
