import React, { useState } from 'react';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { Alert } from '../ui/Alert';
import { authService } from '../../services/authService';

export const ForgotPasswordModal = ({ isOpen, onClose }) => {
  const [step, setStep] = useState(1); // 1 = request code, 2 = verify code, 3 = set new password, 4 = done
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  const handleRequestCode = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Please enter your email address.');
      return;
    }

    setIsLoading(true);
    setError(null);
    setMessage(null);

    try {
      const res = await authService.forgotPassword(cleanEmail);
      setEmail(cleanEmail);
      setMessage(res?.message || 'If an account exists, a 6-digit reset code has been sent to your email.');
      setStep(2);
    } catch (err) {
      setError(err?.message || 'Failed to send reset code. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (!code.trim() || code.trim().length < 6) {
      setError('Please enter the 6-digit code sent to your email.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await authService.verifyResetCode({
        email: email.trim().toLowerCase(),
        code: code.trim(),
      });
      setResetToken(res?.reset_token || '');
      setMessage(res?.message || 'Code verified! Please enter and confirm your new password.');
      setStep(3);
    } catch (err) {
      setError(err?.message || 'Invalid or expired reset code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setError('New password must be at least 8 characters and include a letter and a number.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await authService.resetPassword({
        resetToken,
        email: email.trim().toLowerCase(),
        newPassword,
        confirmPassword,
      });
      setMessage(res?.message || 'Password reset successfully! You can now sign in.');
      setStep(4);
    } catch (err) {
      setError(err?.message || 'Failed to reset password. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleClose = () => {
    setStep(1);
    setEmail('');
    setCode('');
    setResetToken('');
    setNewPassword('');
    setConfirmPassword('');
    setMessage(null);
    setError(null);
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Reset password">
      {step === 1 && (
        <p className="text-xs sm:text-sm text-slate-500 mb-4">
          Enter the email address associated with your VerifyMesh account. We will send a 6-digit code to reset your password (or set a password for a Google account).
        </p>
      )}
      {step === 2 && (
        <p className="text-xs sm:text-sm text-slate-500 mb-4">
          Enter the 6-digit code sent to <strong>{email}</strong> to verify your identity before setting a new password.
        </p>
      )}
      {step === 3 && (
        <p className="text-xs sm:text-sm text-slate-500 mb-4">
          Your code is verified. Enter and confirm your new password for <strong>{email}</strong>.
        </p>
      )}

      {error && <Alert type="error" message={error} className="mb-4" />}
      {message && <Alert type="success" message={message} className="mb-4" />}

      {step === 1 && (
        <form onSubmit={handleRequestCode} className="space-y-4">
          <Input
            id="reset-email"
            label="Email address"
            type="email"
            placeholder="alex.morgan@university.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
          />

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button type="button" variant="secondary" onClick={handleClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={isLoading}>
              Send reset code
            </Button>
          </div>
        </form>
      )}

      {step === 2 && (
        <form onSubmit={handleVerifyCode} className="space-y-4" autoComplete="off">
          <Input
            id="reset-code"
            name="reset-otp-code"
            label="6-digit reset code"
            type="text"
            inputMode="numeric"
            maxLength={6}
            autoComplete="one-time-code"
            placeholder="123456"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
            autoFocus
          />

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => {
                setStep(1);
                setCode('');
                setError(null);
                setMessage(null);
              }}
              className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
            >
              Use a different email
            </button>
            <div className="flex items-center gap-2.5">
              <Button type="button" variant="secondary" onClick={handleClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={isLoading}>
                Verify code
              </Button>
            </div>
          </div>
        </form>
      )}

      {step === 3 && (
        <form onSubmit={handleResetPassword} className="space-y-3.5" autoComplete="off">
          <Input
            id="reset-new-password"
            name="new-password"
            label="New password"
            type="password"
            autoComplete="new-password"
            placeholder="Min 8 chars, letter + number"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            autoFocus
          />
          <Input
            id="reset-confirm-password"
            name="confirm-new-password"
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            placeholder="Re-enter new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button type="button" variant="secondary" onClick={handleClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={isLoading}>
              Reset password
            </Button>
          </div>
        </form>
      )}

      {step === 4 && (
        <div className="flex justify-end pt-2">
          <Button type="button" variant="primary" onClick={handleClose}>
            Back to Sign In
          </Button>
        </div>
      )}
    </Modal>
  );
};
