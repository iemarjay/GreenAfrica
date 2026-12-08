'use client';

import { useCallback, useEffect, useState } from 'react';
import BaseModal from './BaseModal';
import DeviceRequestForm from './DeviceRequestForm';

interface DeviceRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Modal shell around DeviceRequestForm.
 *
 * The form itself lives in DeviceRequestForm so the standalone
 * /request-a-device page can render it without a modal. This component keeps
 * the two things a modal owns: the title, and refusing to close while a
 * submission is in flight.
 *
 * BaseModal unmounts its children when closed, so the form resets itself.
 */
export default function DeviceRequestModal({ isOpen, onClose }: DeviceRequestModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);

  const handleClose = useCallback(() => {
    if (isSubmitting) return;
    setIsSubmitted(false);
    onClose();
  }, [isSubmitting, onClose]);

  // Dismiss itself a few seconds after a successful request, as it always has.
  useEffect(() => {
    if (!isSubmitted) return;
    const timer = setTimeout(() => {
      setIsSubmitted(false);
      onClose();
    }, 3000);
    return () => clearTimeout(timer);
  }, [isSubmitted, onClose]);

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={handleClose}
      title={isSubmitted ? 'Request Submitted!' : 'Request a Device'}
      size="md"
      showCloseButton={!isSubmitted}
    >
      <DeviceRequestForm
        onCancel={handleClose}
        onSubmitted={() => setIsSubmitted(true)}
        onBusyChange={setIsSubmitting}
        successHint="This window will close automatically in a few seconds..."
      />
    </BaseModal>
  );
}
