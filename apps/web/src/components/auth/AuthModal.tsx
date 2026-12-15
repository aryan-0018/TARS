import { Mark } from '../primitives/Mark';
import {useModal} from '../primitives/useModal';
import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { UserRole, UserProfile, UserDTO } from '../../types/contracts';
import { ROLES } from '../../state/useSessionStore';
import { api } from '../../services/client';
import { X, Lock, ArrowRight, User, Mail, ChevronRight, Shield, AlertCircle, Building2 } from 'lucide-react';
import { Spinner } from '../primitives/Spinner';
import { CustomSelect, SelectOption } from '../primitives/CustomSelect';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLogin: (roleOrProfile: UserRole | UserProfile, isNewUser?: boolean) => void;
  initialMode?: 'signin' | 'signup';
  hosted?: boolean;
}

const DEFAULT_TEAM_MEMBERS: { role: UserRole; title: string; initial: string }[] = [
  { role: 'FOUNDER',  title: 'Founder & CEO',        initial: 'A' },
  { role: 'ENGINEER', title: 'Lead Architect',        initial: 'E' },
  { role: 'PRODUCT',  title: 'Head of Product',       initial: 'M' },
  { role: 'NEW_HIRE', title: 'Software Engineer',     initial: 'M' },
];

export const AuthModal: React.FC<AuthModalProps> = ({

  isOpen,
  onClose,
  onLogin,
  initialMode = 'signin',
  hosted = false,
}) => {
  const profileLabel = hosted ? 'workspace profile' : 'local profile';
  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [selectedUser, setSelectedUser] = useState<UserDTO | null>(null);
  const [selectedPersona, setSelectedPersona] = useState<UserRole>('FOUNDER');
  const [showDemoAccounts, setShowDemoAccounts] = useState(false);

  const [usersList, setUsersList] = useState<UserDTO[]>([]);

  // Sign up fields
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('ENGINEER');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Auth flow state
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  // Fetch registered users on open
  useEffect(() => {
    if (isOpen) {
      api.getUsers().then((users) => {
        if (users && users.length > 0) {
          setUsersList(users);
        }
      }).catch((err) => {
        setErrorMsg('Could not load profiles. Check the local gateway.');
      });
    }
  }, [isOpen]);

  useEffect(() => {
    if (initialMode) setMode(initialMode);
  }, [initialMode, isOpen]);

  // Reset on close
  useEffect(() => {
    if (!isOpen) {
      setTimeout(() => {
        setIsAuthenticating(false);

        setErrorMsg(null);
      }, 200);
    }
  }, [isOpen]);

  const panel = useModal(isOpen, onClose);
  if (!isOpen) return null;

  const triggerAuthFlow = (profile: UserProfile, isNewUser = false) => {
    setIsAuthenticating(true);
    setErrorMsg(null);

    // Native macOS/iOS instantaneous feedback — smooth 180ms sheet dissolve
    setTimeout(() => {
      onLogin(profile, isNewUser);
      onClose();
      setIsAuthenticating(false);
    }, 180);
  };

  const handleSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedUser) {
      triggerAuthFlow({
        id: selectedUser.id,
        name: selectedUser.name,
        email: selectedUser.email,
        role: selectedUser.role,
        department: selectedUser.department,
        clearance: selectedUser.clearance,
        company_id: selectedUser.company_id,
        company_name: selectedUser.company_name,
      });
    } else if (showDemoAccounts && selectedPersona) {
      const p = ROLES[selectedPersona];
      triggerAuthFlow({
        name: p.name,
        role: p.role,
        department: p.department,
        clearance: p.clearance,
        company_name: p.company_name,
        company_id: p.company_id,
      });
    } else {
      setErrorMsg('Please select an account or switch to Create Account.');
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newEmail.trim()) {
      setErrorMsg('Please enter both name and email.');
      return;
    }

    setIsAuthenticating(true);
    setErrorMsg(null);

    try {
      const createdUser = await api.createUser({
        name: newName.trim(),
        email: newEmail.trim(),
        role: newRole,
        company_name: newCompany.trim() || undefined,
      });

      // Update local list
      setUsersList((prev) => [...prev, createdUser]);

      triggerAuthFlow({
        id: createdUser.id,
        name: createdUser.name,
        email: createdUser.email,
        role: createdUser.role,
        department: createdUser.department,
        clearance: createdUser.clearance,
        company_id: createdUser.company_id,
        company_name: createdUser.company_name,
      }, true);
    } catch (err: any) {
      setIsAuthenticating(false);
      setErrorMsg(err.message || 'Failed to create profile. Check your details.');
    }
  };

  const roleOptions: SelectOption<UserRole>[] = [
    {
      value: 'FOUNDER',
      label: 'Founder & CEO',
      description: 'Executive Strategy & Governance',
      badge: 'Level 3',
    },
    {
      value: 'ENGINEER',
      label: 'Engineering & Architecture Lead',
      description: 'Code Invariants & Systems Architecture',
      badge: 'Level 2',
    },
    {
      value: 'PRODUCT',
      label: 'Product & Intelligence Lead',
      description: 'Customer Call Studio & Spec Synthesis',
      badge: 'Level 2',
    },
    {
      value: 'SALES',
      label: 'Sales & Growth Lead',
      description: 'Client Commitments & Growth Pipeline',
      badge: 'Level 2',
    },
    {
      value: 'NEW_HIRE',
      label: 'Software Engineer',
      description: 'Team Onboarding & Institutional Knowledge',
      badge: 'Level 1',
    },
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 transition-all duration-300 select-none animate-fade-in"
      onClick={onClose}
    >
      {/* Scrim — full screen high-contrast blur */}
      <div className="fixed inset-0 modal-scrim transition-opacity duration-300" aria-hidden="true" />

      {/* Modal card */}
      <div
        className="profile-sheet relative w-full max-w-[430px] z-10 animate-apple-in"
        role="dialog" tabIndex={-1} ref={panel} aria-modal="true" aria-label="Local profiles"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative">
          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 z-10 w-7 h-7 rounded-full bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.10] dark:hover:bg-white/[0.15] text-[#86868B] dark:text-[#8E8E93] hover:text-black dark:hover:text-white transition-all flex items-center justify-center"
            aria-label="Close"
          >
            <X className="w-3.5 h-3.5" />
          </button>

          {/* Content */}
          <div className="p-6 pt-7 space-y-5">

            {/* Brand header */}
            <div className="profile-head">
              <div className="sheet-brand"><Mark/> TARS</div>
              <h2 className="text-[20px] font-bold tracking-tight text-black dark:text-white leading-tight">
                {mode === 'signin' ? `Open a ${profileLabel}` : `Create a ${profileLabel}`}
              </h2>
            </div>

            {/* Mode toggle — native Apple segmented control */}
            <div className="profile-modes">
              {(['signin', 'signup'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m} onClick={() => setMode(m)}
                >
                  {m === 'signin' ? 'Open profile' : 'Create profile'}
                </button>
              ))}
            </div>

            {/* ─── SIGN IN FORM ─── */}
            {mode === 'signin' ? (
              <form onSubmit={handleSignIn} className="space-y-4">
                {/* Account list */}
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-[#86868B] dark:text-[#8E8E93] uppercase tracking-wider px-1 mb-1">
                    Choose a profile
                  </div>
                  <div className="space-y-1">
                    {usersList.length > 0 ? (
                      usersList.map((u) => {
                        const isSelected = selectedUser?.id === u.id;
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => {
                              setSelectedUser(u);
                              setSelectedPersona(u.role);
                            }}
                            className="profile-option" aria-pressed={isSelected}
                          >
                            <div className="flex items-center gap-3">
                              <div className="profile-initial">
                                {u.name.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="text-[13px] font-semibold text-black dark:text-white leading-tight truncate">
                                  {u.name}
                                </div>
                                <div className="text-[11px] text-[#86868B] dark:text-[#8E8E93] truncate">
                                  {u.role} • {u.department}{u.company_name ? ` • ${u.company_name}` : ''}
                                </div>
                              </div>
                            </div>
                            <div
                              className="profile-selection" aria-hidden="true"
                            />
                          </button>
                        );
                      })
                    ) : (
                      <div className="p-3.5 text-center rounded-[12px] bg-black/[0.02] dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.08]">
                        <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">
                          No registered accounts found yet.
                        </p>
                        <button
                          type="button"
                          onClick={() => setMode('signup')}
                          className="mt-1.5 text-[12px] font-semibold text-[#0071E3] dark:text-[#0A84FF] hover:underline cursor-pointer"
                        >
                          Create your company workspace account →
                        </button>
                      </div>
                    )}

                    {/* Expandable Demo Personas (isolated to sandbox testing) */}
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => setShowDemoAccounts(!showDemoAccounts)}
                        className="text-[11px] text-[#86868B] dark:text-[#8E8E93] hover:text-black dark:hover:text-white transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        <span>{showDemoAccounts ? 'Hide Demo Personas' : 'Explore with Aetherflow Demo Personas'}</span>
                        <ChevronRight className={`w-3 h-3 transition-transform ${showDemoAccounts ? 'rotate-90' : ''}`} />
                      </button>
                      {showDemoAccounts && (
                        <div className="mt-2 space-y-1 pt-1.5 border-t border-black/[0.06] dark:border-white/[0.08]">
                          {DEFAULT_TEAM_MEMBERS.map((m) => {
                            const p = ROLES[m.role];
                            const isSelected = !selectedUser && selectedPersona === m.role;
                            return (
                              <button
                                key={m.role}
                                type="button"
                                onClick={() => {
                                  setSelectedUser(null);
                                  setSelectedPersona(m.role);
                                }}
                                className="profile-option" aria-pressed={isSelected}
                              >
                                <div className="flex items-center gap-2.5">
                                  <div className="profile-initial">
                                    {m.initial}
                                  </div>
                                  <div>
                                    <div className="text-[12px] font-medium text-black dark:text-white leading-tight">
                                      {p.name}
                                    </div>
                                    <div className="text-[10px] text-[#86868B] dark:text-[#8E8E93]">
                                      {m.title} (Demo)
                                    </div>
                                  </div>
                                </div>
                                <div
                                  className="profile-selection" aria-hidden="true"
                                />
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <p className="text-xs text-tars-text-secondary">
                  {hosted
                    ? 'Team members share workspace records. Profiles select a role for working with those records.'
                    : 'Profiles on this device open without a password. Use TARS on a trusted computer.'}
                </p>

                {errorMsg && <p role="alert" className="text-red-600 text-sm">{errorMsg}</p>}
                <button
                  type="submit"
                  disabled={isAuthenticating}
                  className="profile-submit"
                >
                  {isAuthenticating ? (
                    <Spinner size="xs" />
                  ) : (
                    <>
                      <span>Continue</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </form>
            ) : (
              /* ─── SIGN UP FORM ─── */
              <form onSubmit={handleSignUpSubmit} className="space-y-3.5">
                <div>
                  <label htmlFor="profile-name" className="block text-[11px] font-medium text-[#86868B] dark:text-[#8E8E93] mb-1 px-1 uppercase tracking-wider">
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="w-3.5 h-3.5 text-[#8E8E93] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input id="profile-name"
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Name"
                      required
                      className="profile-input"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="profile-email" className="block text-[11px] font-medium text-[#86868B] dark:text-[#8E8E93] mb-1 px-1 uppercase tracking-wider">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-[#8E8E93] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input id="profile-email"
                      type="email"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="name@company.internal"
                      required
                      className="profile-input"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="profile-company" className="block text-[11px] font-medium text-[#86868B] dark:text-[#8E8E93] mb-1 px-1 uppercase tracking-wider">
                    Company name
                  </label>
                  <div className="relative">
                    <Building2 className="w-3.5 h-3.5 text-[#8E8E93] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input id="profile-company"
                      type="text"
                      value={newCompany}
                      onChange={(e) => setNewCompany(e.target.value)}
                      placeholder="e.g. Sovereign Labs, Inc."
                      className="profile-input"
                    />
                  </div>
                </div>

                <CustomSelect
                  value={newRole}
                  onChange={(val) => setNewRole(val as UserRole)}
                  options={roleOptions}
                  label="Role and access"
                />

                {errorMsg && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-[10px] bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-[12px]">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {/* Create account CTA */}
                <button
                  type="submit"
                  disabled={isAuthenticating}
                  className="profile-submit"
                >
                  {isAuthenticating ? (
                    <Spinner size="xs" />
                  ) : (
                    <>
                      <span>Create {profileLabel}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
