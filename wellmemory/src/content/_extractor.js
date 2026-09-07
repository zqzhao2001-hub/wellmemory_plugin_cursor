// 共享的 HTML -> Markdown 抽取器，用于 AI 对话页面。
// 注意：MV3 content script 不支持 ES module，因此通过 manifest 里把
// 这个文件放在 chatgpt.js / claude.js / gemini.js 之前来共享 window 作用域。

(function () {
  if (window.__wmExtractor) return;

  const SKIP_TAGS = new Set(['BUTTON', 'SVG', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME']);
  // 这些 role/aria 属性的元素一般是工具栏、操作按钮等，统一忽略
  const SKIP_ROLES = new Set(['button', 'menu', 'menubar', 'toolbar', 'tab', 'tablist']);

  function shouldSkip(node) {
    if (!node || node.nodeType !== 1) return false;
    if (SKIP_TAGS.has(node.tagName)) return true;
    if (node.hasAttribute('aria-hidden') && node.getAttribute('aria-hidden') === 'true') return true;
    const role = node.getAttribute('role');
    if (role && SKIP_ROLES.has(role)) return true;
    // 只有图标的元素，常见特征：含 svg 但本身没有可见文本
    return false;
  }

  function htmlToMd(root) {
    const out = [];

    function walk(n) {
      if (!n) return;
      if (n.nodeType === 3) {
        out.push(n.nodeValue);
        return;
      }
      if (n.nodeType !== 1) return;
      if (shouldSkip(n)) return;

      const tag = n.tagName;
      switch (tag) {
        case 'H1': out.push('\n\n# '); walkChildren(n); out.push('\n'); break;
        case 'H2': out.push('\n\n## '); walkChildren(n); out.push('\n'); break;
        case 'H3': out.push('\n\n### '); walkChildren(n); out.push('\n'); break;
        case 'H4': out.push('\n\n#### '); walkChildren(n); out.push('\n'); break;
        case 'H5': out.push('\n\n##### '); walkChildren(n); out.push('\n'); break;
        case 'H6': out.push('\n\n###### '); walkChildren(n); out.push('\n'); break;
        case 'STRONG':
        case 'B':
          out.push('**'); walkChildren(n); out.push('**'); break;
        case 'EM':
        case 'I':
          out.push('*'); walkChildren(n); out.push('*'); break;
        case 'DEL':
        case 'S':
          out.push('~~'); walkChildren(n); out.push('~~'); break;
        case 'CODE': {
          const inPre = n.parentNode && n.parentNode.tagName === 'PRE';
          if (inPre) {
            out.push(n.textContent || '');
          } else {
            out.push('`'); out.push(n.textContent || ''); out.push('`');
          }
          break;
        }
        case 'PRE': {
          const codeEl = n.querySelector('code');
          let lang = '';
          if (codeEl) {
            const cls = codeEl.className || '';
            const m = cls.match(/(?:language|lang)-([\w+-]+)/);
            if (m) lang = m[1];
          }
          out.push('\n\n```' + lang + '\n');
          out.push((codeEl ? codeEl.textContent : n.textContent) || '');
          out.push('\n```\n\n');
          break;
        }
        case 'A': {
          const href = n.getAttribute('href') || '';
          const text = (n.textContent || '').trim();
          if (href && text && href !== text) {
            out.push('['); walkChildren(n); out.push(`](${href})`);
          } else {
            walkChildren(n);
          }
          break;
        }
        case 'UL':
        case 'OL':
          out.push('\n');
          walkList(n, tag === 'OL');
          out.push('\n');
          break;
        case 'P':
          out.push('\n\n'); walkChildren(n); out.push('\n');
          break;
        case 'BR':
          out.push('  \n'); break;
        case 'BLOCKQUOTE':
          out.push('\n\n> '); walkChildren(n); out.push('\n');
          break;
        case 'HR':
          out.push('\n\n---\n\n'); break;
        case 'TABLE':
          out.push('\n\n');
          walkTable(n);
          out.push('\n');
          break;
        case 'IMG': {
          const alt = n.getAttribute('alt') || '';
          const src = n.getAttribute('src') || '';
          if (src) out.push(`![${alt}](${src})`);
          break;
        }
        default:
          walkChildren(n);
      }
    }

    function walkChildren(n) {
      n.childNodes.forEach(walk);
    }

    function walkList(listEl, ordered) {
      let idx = 1;
      Array.from(listEl.children).forEach((li) => {
        if (li.tagName !== 'LI') return;
        out.push(ordered ? `\n${idx++}. ` : '\n- ');
        walkChildren(li);
      });
    }

    function walkTable(tbl) {
      const rows = Array.from(tbl.querySelectorAll('tr'));
      if (!rows.length) return;
      const matrix = rows.map((r) =>
        Array.from(r.children).map((c) => (c.textContent || '').trim().replace(/\|/g, '\\|'))
      );
      const colCount = Math.max(...matrix.map((r) => r.length));
      matrix.forEach((row, ri) => {
        while (row.length < colCount) row.push('');
        out.push('| ' + row.join(' | ') + ' |\n');
        if (ri === 0) {
          out.push('| ' + Array(colCount).fill('---').join(' | ') + ' |\n');
        }
      });
    }

    walk(root);
    return out
      .join('')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // 把节点克隆出来，移除一些常见的 UI 噪音再交给 htmlToMd
  function cleanClone(node, extraSelectors = []) {
    const clone = node.cloneNode(true);
    const selectors = [
      'button',
      '[role="button"]',
      '[role="toolbar"]',
      '[role="menu"]',
      '[aria-hidden="true"]',
      'svg',
      'script',
      'style',
      'noscript',
      ...extraSelectors,
    ];
    clone.querySelectorAll(selectors.join(',')).forEach((el) => el.remove());
    return clone;
  }

  function nodeToMarkdown(node, extraSelectors = []) {
    if (!node) return '';
    const clone = cleanClone(node, extraSelectors);
    return htmlToMd(clone);
  }

  window.__wmExtractor = {
    htmlToMd,
    cleanClone,
    nodeToMarkdown,
  };
})();
