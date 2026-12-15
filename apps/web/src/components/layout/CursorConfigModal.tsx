import { Dialog } from '../primitives/Dialog';
import React, { useState } from 'react';
import { Button } from '../primitives/Button';
import {
  Download,
  Copy,
  Check,
  Terminal,
  FileCode,
  Shield,
  ExternalLink,
  X,
  Code2,
  Cpu,
} from 'lucide-react';
import { CursorMcpConfig } from '../../types/contracts';

interface CursorConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CursorConfigModal: React.FC<CursorConfigModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [downloaded, setDownloaded] = useState(false);



  const configPayload: CursorMcpConfig = {
    mcpServers: {
      "tars-cortex": {
        command: "python",
        args: ["apps/api/cortex/mcp_server.py"],
        env: {
          "PYTHONUNBUFFERED": "1",
          "TARS_GATEWAY_URL": "http://127.0.0.1:7777"
        }
      }
    }
  };

  const jsonString = JSON.stringify(configPayload, null, 2);

  const [copyError,setCopyError] = useState(false);
  const handleCopy = async () => {
    setCopyError(false);
    try { await navigator.clipboard.writeText(jsonString); }
    catch { setCopyError(true); return; }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mcp.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2500);
  };

  return <Dialog isOpen={isOpen} onClose={onClose} title="Connect Cursor" width="max-w-2xl"
    description="Let Cursor query this workspace through the local TARS gateway."
    footer={<><Button variant="secondary" onClick={handleCopy} icon={<Copy size={15}/>}>{copied?'Copied':'Copy JSON'}</Button>
      <Button variant="primary" onClick={handleDownload} icon={<Download size={15}/>}>{downloaded?'Downloaded':'Download mcp.json'}</Button></>}>
    <ol className="cursor-steps">
      <li>Start the gateway and open the TARS project root in Cursor. Check the Python command and gateway address below.</li>
      <li>Save the configuration as <code>.cursor/mcp.json</code>. If you already have a file, merge the TARS entry into <code>mcpServers</code>.</li>
      <li>Enable the server in Cursor’s MCP settings. Check your editor’s data settings before sharing workspace content.</li>
    </ol>
    <pre className="cursor-preview">{jsonString}</pre>
    {copyError && <p role="alert">Clipboard unavailable. Select the JSON above to copy it manually.</p>}
  </Dialog>;
};
