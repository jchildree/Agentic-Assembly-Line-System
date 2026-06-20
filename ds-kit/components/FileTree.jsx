import { useState } from 'react';
import '../styles/components.css';

function buildTree(paths) {
  const root = {};
  for (const { type, path: p } of paths) {
    const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
    let node = root;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isLast = i === parts.length - 1;
      if (!node[part]) {
        node[part] = isLast && type === 'file' ? null : {};
      }
      if (node[part] !== null) node = node[part];
    }
  }
  return root;
}

function TreeNode({ name, node, depth }) {
  const [open, setOpen] = useState(depth < 2);
  const isDir = node !== null && typeof node === 'object';

  if (!isDir) {
    return (
      <div className="ft-file" style={{ paddingLeft: 12 + depth * 14 + 'px' }}>
        <span className="ft-icon">F</span>
        <span className="ft-name">{name}</span>
      </div>
    );
  }

  const children = Object.entries(node).sort(([an, av], [bn, bv]) => {
    const aIsDir = av !== null && typeof av === 'object';
    const bIsDir = bv !== null && typeof bv === 'object';
    if (aIsDir !== bIsDir) return aIsDir ? -1 : 1;
    return an.localeCompare(bn);
  });

  return (
    <div>
      <div
        className="ft-dir"
        style={{ paddingLeft: 12 + depth * 14 + 'px' }}
        onClick={() => setOpen(o => !o)}
      >
        <span className="ft-icon">{open ? 'v' : '>'}</span>
        <span className="ft-name">{name}</span>
      </div>
      {open && children.map(([childName, childNode]) => (
        <TreeNode key={childName} name={childName} node={childNode} depth={depth + 1} />
      ))}
    </div>
  );
}

/**
 * Collapsible file/directory tree built from a flat list of `{type, path}`
 * entries. Directories sort before files; the first two levels start expanded.
 * @category Data
 */
export function FileTree({ entries = [], ready = true }) {
  if (!entries || entries.length === 0) {
    return (
      <div className="ft-empty">
        {ready ? 'No files yet.' : 'Scanning...'}
      </div>
    );
  }

  const tree = buildTree(entries);
  const topLevel = Object.entries(tree).sort(([an, av], [bn, bv]) => {
    const aIsDir = av !== null && typeof av === 'object';
    const bIsDir = bv !== null && typeof bv === 'object';
    if (aIsDir !== bIsDir) return aIsDir ? -1 : 1;
    return an.localeCompare(bn);
  });

  return (
    <div className="ft-root">
      {topLevel.map(([name, node]) => (
        <TreeNode key={name} name={name} node={node} depth={0} />
      ))}
    </div>
  );
}
