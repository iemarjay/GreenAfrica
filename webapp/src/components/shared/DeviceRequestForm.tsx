'use client';

import { useState } from 'react';
import { createDeviceRequest } from '@/lib/firebase/firestore';

interface FormData {
  name: string;
  email: string;
  phone: string;
  location: string;
}

interface FormErrors {
  name?: string;
  email?: string;
  phone?: string;
  location?: string;
  general?: string;
}

interface DeviceRequestFormProps {
  /** Rendered as a Cancel button when supplied. Omit it outside a modal. */
  onCancel?: () => void;
  /** Fired once the Firestore write lands, so a host can react (close, track). */
  onSubmitted?: () => void;
  /** Extra line under the thank-you, e.g. a modal's auto-close notice. */
  successHint?: string;
  /** Mirrors the in-flight state, so a modal host can refuse to close mid-submit. */
  onBusyChange?: (busy: boolean) => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[\d\s\-()]{10,}$/;

/**
 * The "request a machine" lead form, extracted from DeviceRequestModal so it
 * can be used both in that modal and on the standalone /request-a-device page.
 *
 * The validation, the Firestore write and the field markup are unchanged from
 * the modal; only the surrounding shell is now the caller's business.
 */
export default function DeviceRequestForm({
  onCancel,
  onSubmitted,
  successHint,
  onBusyChange,
}: DeviceRequestFormProps) {
  const [formData, setFormData] = useState<FormData>({
    name: '',
    email: '',
    phone: '',
    location: '',
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  const validateForm = (): boolean => {
    const newErrors: FormErrors = {};

    if (!formData.name.trim()) {
      newErrors.name = 'Name is required';
    }

    if (!formData.email.trim()) {
      newErrors.email = 'Email is required';
    } else if (!EMAIL_PATTERN.test(formData.email)) {
      newErrors.email = 'Please enter a valid email address';
    }

    if (!formData.phone.trim()) {
      newErrors.phone = 'Phone number is required';
    } else if (!PHONE_PATTERN.test(formData.phone.trim())) {
      newErrors.phone = 'Please enter a valid phone number';
    }

    if (!formData.location.trim()) {
      newErrors.location = 'Location is required';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) return;

    setIsSubmitting(true);
    onBusyChange?.(true);
    setErrors({});

    try {
      await createDeviceRequest({
        name: formData.name.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        location: formData.location.trim(),
      });

      setIsSuccess(true);
      onSubmitted?.();
    } catch (error) {
      console.error('Error submitting device request:', error);
      setErrors({ general: 'Failed to submit request. Please try again.' });
    } finally {
      setIsSubmitting(false);
      onBusyChange?.(false);
    }
  };

  const handleInputChange = (field: keyof FormData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const fieldClasses = (hasError: boolean) =>
    `w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2e7d33] focus:border-transparent transition-colors duration-200 ${
      hasError ? 'border-red-500' : 'border-gray-300'
    }`;

  if (isSuccess) {
    return (
      <div className="text-center py-8">
        <div className="bg-[#ecfced] rounded-full w-16 h-16 flex items-center justify-center mx-auto mb-4">
          <svg
            className="w-8 h-8 text-[#2e7d33]"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M5 13l4 4L19 7"
            />
          </svg>
        </div>
        <h3 className="text-xl font-semibold text-gray-900 mb-2">
          Thank you for your request!
        </h3>
        <p className="text-gray-600 mb-4">
          We&apos;ve received your device request and will review it shortly. Our team will
          contact you within 24-48 hours to discuss the next steps.
        </p>
        {successHint && <p className="text-sm text-gray-500">{successHint}</p>}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="space-y-4">
        <div>
          <label htmlFor="name" className="block text-sm font-medium text-gray-700 mb-2">
            Full Name *
          </label>
          <input
            type="text"
            id="name"
            value={formData.name}
            onChange={(e) => handleInputChange('name', e.target.value)}
            className={fieldClasses(Boolean(errors.name))}
            placeholder="Enter your full name"
            disabled={isSubmitting}
          />
          {errors.name && <p className="mt-1 text-sm text-red-600">{errors.name}</p>}
        </div>

        <div>
          <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-2">
            Email Address *
          </label>
          <input
            type="email"
            id="email"
            value={formData.email}
            onChange={(e) => handleInputChange('email', e.target.value)}
            className={fieldClasses(Boolean(errors.email))}
            placeholder="Enter your email address"
            disabled={isSubmitting}
          />
          {errors.email && <p className="mt-1 text-sm text-red-600">{errors.email}</p>}
        </div>

        <div>
          <label htmlFor="phone" className="block text-sm font-medium text-gray-700 mb-2">
            Phone Number *
          </label>
          <input
            type="tel"
            id="phone"
            value={formData.phone}
            onChange={(e) => handleInputChange('phone', e.target.value)}
            className={fieldClasses(Boolean(errors.phone))}
            placeholder="+234 xxx xxx xxxx"
            disabled={isSubmitting}
          />
          {errors.phone && <p className="mt-1 text-sm text-red-600">{errors.phone}</p>}
        </div>

        <div>
          <label htmlFor="location" className="block text-sm font-medium text-gray-700 mb-2">
            Location/Address *
          </label>
          <textarea
            id="location"
            value={formData.location}
            onChange={(e) => handleInputChange('location', e.target.value)}
            rows={3}
            className={`${fieldClasses(Boolean(errors.location))} resize-none`}
            placeholder="Enter the complete address where you'd like the device installed"
            disabled={isSubmitting}
          />
          {errors.location && <p className="mt-1 text-sm text-red-600">{errors.location}</p>}
        </div>
      </div>

      {errors.general && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
          <p className="text-sm text-red-600">{errors.general}</p>
        </div>
      )}

      <div className="p-4 bg-[#e8f3e9] border border-[#2e7d33]/20 rounded-lg">
        <p className="text-sm text-[#2e7d33]">
          <strong>Note:</strong> Our team will review your request and contact you within 24-48
          hours to discuss placement requirements and next steps.
        </p>
      </div>

      <div className="flex gap-3 pt-4">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-offset-2 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={isSubmitting}
          className="flex-1 px-4 py-2 bg-[#2e7d33] text-white rounded-lg hover:bg-[#1b5e20] focus:outline-none focus:ring-2 focus:ring-[#2e7d33] focus:ring-offset-2 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
        >
          {isSubmitting ? (
            <>
              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
              Submitting...
            </>
          ) : (
            'Submit Request'
          )}
        </button>
      </div>
    </form>
  );
}
