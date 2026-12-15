import {useModal} from './useModal';
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
  /** Set to true for wide content dialogs */
  wide?: boolean;
}

export const Dialog: React.FC<DialogProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  width = 'max-w-md',
}) => {
  const panel = useModal(isOpen, onClose);
  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-4 animate-fade-in select-none">
      {/* Full screen scrim */}
      <div
        className="fixed inset-0 modal-scrim transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Dialog panel */}
      <div
        className={`paper-dialog relative w-full z-10 animate-modal-in ${width}`}
        ref={panel} role="dialog" aria-label={title} tabIndex={-1}
        aria-modal="true"
      >
        <div className="paper-heading">
          <div>
            <h3 className="text-[15px] font-semibold tracking-tight text-black dark:text-white leading-tight">
              {title}
            </h3>
            {description && (
              <p className="text-[13px] text-[#6E6E73] dark:text-[#8E8E93] mt-0.5 leading-snug">
                {description}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="paper-close"
            aria-label="Close dialog"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Body */}
        {children && (
          <div className="paper-content px-6 py-4 text-[13px] text-[#3C3C43] dark:text-[#EBEBF5]">
            {children}
          </div>
        )}

        {/* Footer */}
        {footer && (
          <div className="paper-footer px-6 py-4 bg-black/[0.02] dark:bg-white/[0.03] border-t border-black/[0.06] dark:border-white/[0.07] flex items-center justify-end gap-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
