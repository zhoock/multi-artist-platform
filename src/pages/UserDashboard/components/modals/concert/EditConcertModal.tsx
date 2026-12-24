import { FormEvent, useCallback, useEffect, useId, useState } from 'react';
import clsx from 'clsx';

import type { Concert } from '@entities/concert';
import { normalizeConcertTicketsUrl } from '@entities/concert/lib/normalizeConcertTicketsUrl';
import { Popup, PopupCloseButton } from '@shared/ui/popup';
import { ModalCloseIcon } from '@shared/ui/icons/ModalCloseIcon';
import { getToken } from '@shared/lib/auth';
import { fetchWithAuthSession } from '@shared/lib/authFetch';
import { getHttpErrorMessage, readJsonFromApiResponse } from '@shared/lib/errors/apiError';
import '@shared/ui/dashboard-save/dashboard-save.scss';

import { isoToLocalDatetimeInput, localDatetimeInputToIso } from '../../concerts/concertFormUtils';
import {
  mapConcertErrorToFields,
  validateConcertFormClient,
  type ConcertFormField,
  type ConcertFormFieldErrors,
} from '../../concerts/concertFormFieldErrors';
import './EditConcertModal.style.scss';

export type EditConcertModalCopy = {
  titleCreate: string;
  titleEdit: string;
  city: string;
  venue: string;
  startsAt: string;
  doorsAt: string;
  ticketsUrl: string;
  save: string;
  cancel: string;
  close: string;
  saving: string;
  authRequired: string;
  fieldRequired: string;
  ticketsUrlInvalid: string;
};

type EditConcertModalProps = {
  isOpen: boolean;
  concert: Concert | null;
  copy: EditConcertModalCopy;
  onClose: () => void;
  onSaved: () => void;
};

function emptyDraft(): Omit<Concert, 'id' | 'concertId'> {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  const iso = now.toISOString();
  return {
    city: '',
    venue: '',
    startsAt: iso,
    doorsAt: iso,
    ticketsUrl: '',
  };
}

export function EditConcertModal({
  isOpen,
  concert,
  copy,
  onClose,
  onSaved,
}: EditConcertModalProps) {
  const formId = useId();
  const isNew = !concert?.id;
  const [city, setCity] = useState('');
  const [venue, setVenue] = useState('');
  const [startsAtLocal, setStartsAtLocal] = useState('');
  const [doorsAtLocal, setDoorsAtLocal] = useState('');
  const [ticketsUrl, setTicketsUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<ConcertFormFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const clearFieldError = useCallback((field: ConcertFormField) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const applyErrorMessage = useCallback((message: string) => {
    const mapped = mapConcertErrorToFields(message);
    setFieldErrors(mapped.fieldErrors);
    setFormError(mapped.formError);
  }, []);

  const resetValidationState = useCallback(() => {
    setFieldErrors({});
    setFormError(null);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const base = concert ?? ({ ...emptyDraft(), id: '', concertId: '' } as Concert);
    setCity(base.city);
    setVenue(base.venue);
    setStartsAtLocal(isoToLocalDatetimeInput(base.startsAt));
    setDoorsAtLocal(isoToLocalDatetimeInput(base.doorsAt || base.startsAt));
    setTicketsUrl(base.ticketsUrl);
    resetValidationState();
  }, [isOpen, concert, resetValidationState]);

  const handleClose = () => {
    if (loading) return;
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;

    const startsAt = localDatetimeInputToIso(startsAtLocal);
    const doorsAt = localDatetimeInputToIso(doorsAtLocal) ?? startsAt;

    const fieldRequiredMessage = copy.fieldRequired?.trim() || 'This field is required';

    const ticketsUrlInvalidMessage =
      copy.ticketsUrlInvalid?.trim() || 'Enter a valid tickets link (https://…)';

    const clientErrors = validateConcertFormClient({
      city,
      venue,
      startsAtIso: startsAt,
      doorsAtIso: doorsAt,
      ticketsUrl,
      fieldRequired: fieldRequiredMessage,
      ticketsUrlInvalid: ticketsUrlInvalidMessage,
    });
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setFormError(null);
      return;
    }

    const normalizedTicketsUrl = normalizeConcertTicketsUrl(ticketsUrl.trim());
    if (!normalizedTicketsUrl) {
      setFieldErrors({ ticketsUrl: ticketsUrlInvalidMessage });
      setFormError(null);
      return;
    }

    const token = getToken();
    if (!token) {
      setFieldErrors({});
      setFormError(copy.authRequired);
      return;
    }

    setLoading(true);
    resetValidationState();

    const body = {
      city: city.trim(),
      venue: venue.trim(),
      startsAt,
      doorsAt,
      ticketsUrl: normalizedTicketsUrl,
    };

    const url = isNew
      ? '/api/concerts-api'
      : `/api/concerts-api?id=${encodeURIComponent(concert!.id)}`;

    try {
      const response = await fetchWithAuthSession(url, {
        method: isNew ? 'POST' : 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });

      const payload = await readJsonFromApiResponse(response);

      if (!response.ok) {
        throw new Error(getHttpErrorMessage(payload, response.status, 'error'));
      }

      onSaved();
      onClose();
    } catch (err) {
      applyErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const cityId = `${formId}-city`;
  const venueId = `${formId}-venue`;
  const startsId = `${formId}-starts`;
  const doorsId = `${formId}-doors`;
  const ticketsId = `${formId}-tickets`;

  return (
    <Popup isActive={isOpen} onClose={handleClose} closeBlocked={loading}>
      <div className="edit-concert-modal">
        <div
          className={`edit-concert-modal__card${loading ? ' edit-concert-modal__card--saving' : ''}`}
          aria-busy={loading}
        >
          <header className="edit-concert-modal__header">
            <h2 className="edit-concert-modal__title">
              {isNew ? copy.titleCreate : copy.titleEdit}
            </h2>
            <button
              type="button"
              className="edit-concert-modal__close"
              onClick={handleClose}
              disabled={loading}
              aria-label={copy.close}
            >
              <ModalCloseIcon />
            </button>
          </header>

          <div className="edit-concert-modal__body">
            <div className="edit-concert-modal__content-column">
              <form
                id={formId}
                className="edit-concert-modal__form"
                onSubmit={(ev) => void handleSubmit(ev)}
                noValidate
              >
                {formError ? (
                  <p className="edit-concert-modal__field-error" role="alert">
                    {formError}
                  </p>
                ) : null}

                <div className="edit-concert-modal__field">
                  <label htmlFor={cityId} className="edit-concert-modal__label">
                    {copy.city}
                  </label>
                  <input
                    id={cityId}
                    className={clsx(
                      'edit-concert-modal__input',
                      fieldErrors.city && 'edit-concert-modal__input--invalid'
                    )}
                    value={city}
                    onChange={(e) => {
                      setCity(e.target.value);
                      clearFieldError('city');
                    }}
                    required
                    autoComplete="address-level2"
                    disabled={loading}
                    aria-invalid={Boolean(fieldErrors.city)}
                    aria-describedby={fieldErrors.city ? `${cityId}-error` : undefined}
                  />
                  {fieldErrors.city ? (
                    <p
                      id={`${cityId}-error`}
                      className="edit-concert-modal__field-error"
                      role="alert"
                    >
                      {fieldErrors.city}
                    </p>
                  ) : null}
                </div>

                <div className="edit-concert-modal__field">
                  <label htmlFor={venueId} className="edit-concert-modal__label">
                    {copy.venue}
                  </label>
                  <input
                    id={venueId}
                    className={clsx(
                      'edit-concert-modal__input',
                      fieldErrors.venue && 'edit-concert-modal__input--invalid'
                    )}
                    value={venue}
                    onChange={(e) => {
                      setVenue(e.target.value);
                      clearFieldError('venue');
                    }}
                    required
                    disabled={loading}
                    aria-invalid={Boolean(fieldErrors.venue)}
                    aria-describedby={fieldErrors.venue ? `${venueId}-error` : undefined}
                  />
                  {fieldErrors.venue ? (
                    <p
                      id={`${venueId}-error`}
                      className="edit-concert-modal__field-error"
                      role="alert"
                    >
                      {fieldErrors.venue}
                    </p>
                  ) : null}
                </div>

                <div className="edit-concert-modal__datetime-row">
                  <div className="edit-concert-modal__field">
                    <label htmlFor={startsId} className="edit-concert-modal__label">
                      {copy.startsAt}
                    </label>
                    <input
                      id={startsId}
                      className={clsx(
                        'edit-concert-modal__input',
                        'edit-concert-modal__input--datetime',
                        fieldErrors.startsAt && 'edit-concert-modal__input--invalid'
                      )}
                      type="datetime-local"
                      value={startsAtLocal}
                      onChange={(e) => {
                        setStartsAtLocal(e.target.value);
                        clearFieldError('startsAt');
                      }}
                      required
                      disabled={loading}
                      aria-invalid={Boolean(fieldErrors.startsAt)}
                      aria-describedby={fieldErrors.startsAt ? `${startsId}-error` : undefined}
                    />
                    {fieldErrors.startsAt ? (
                      <p
                        id={`${startsId}-error`}
                        className="edit-concert-modal__field-error"
                        role="alert"
                      >
                        {fieldErrors.startsAt}
                      </p>
                    ) : null}
                  </div>

                  <div className="edit-concert-modal__field">
                    <label htmlFor={doorsId} className="edit-concert-modal__label">
                      {copy.doorsAt}
                    </label>
                    <input
                      id={doorsId}
                      className={clsx(
                        'edit-concert-modal__input',
                        'edit-concert-modal__input--datetime',
                        fieldErrors.doorsAt && 'edit-concert-modal__input--invalid'
                      )}
                      type="datetime-local"
                      value={doorsAtLocal}
                      onChange={(e) => {
                        setDoorsAtLocal(e.target.value);
                        clearFieldError('doorsAt');
                      }}
                      required
                      disabled={loading}
                      aria-invalid={Boolean(fieldErrors.doorsAt)}
                      aria-describedby={fieldErrors.doorsAt ? `${doorsId}-error` : undefined}
                    />
                    {fieldErrors.doorsAt ? (
                      <p
                        id={`${doorsId}-error`}
                        className="edit-concert-modal__field-error"
                        role="alert"
                      >
                        {fieldErrors.doorsAt}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="edit-concert-modal__field">
                  <label htmlFor={ticketsId} className="edit-concert-modal__label">
                    {copy.ticketsUrl}
                  </label>
                  <input
                    id={ticketsId}
                    className={clsx(
                      'edit-concert-modal__input',
                      fieldErrors.ticketsUrl && 'edit-concert-modal__input--invalid'
                    )}
                    type="text"
                    inputMode="url"
                    autoComplete="url"
                    value={ticketsUrl}
                    onChange={(e) => {
                      setTicketsUrl(e.target.value);
                      clearFieldError('ticketsUrl');
                    }}
                    required
                    placeholder="https://"
                    disabled={loading}
                    aria-invalid={Boolean(fieldErrors.ticketsUrl)}
                    aria-describedby={fieldErrors.ticketsUrl ? `${ticketsId}-error` : undefined}
                  />
                  {fieldErrors.ticketsUrl ? (
                    <p
                      id={`${ticketsId}-error`}
                      className="edit-concert-modal__field-error"
                      role="alert"
                    >
                      {fieldErrors.ticketsUrl}
                    </p>
                  ) : null}
                </div>
              </form>
            </div>
          </div>

          <div className="edit-concert-modal__actions">
            <div className="edit-concert-modal__actions-bar">
              <div className="edit-concert-modal__actions-trailing">
                <PopupCloseButton
                  type="button"
                  className="edit-concert-modal__button edit-concert-modal__button--cancel"
                  disabled={loading}
                >
                  {copy.cancel}
                </PopupCloseButton>
                <button
                  type="submit"
                  form={formId}
                  className={`edit-concert-modal__button edit-concert-modal__button--primary${
                    loading ? ' edit-concert-modal__button--primary-loading' : ''
                  }`}
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <span className="edit-concert-modal__button-spinner" aria-hidden />
                      {copy.saving}
                    </>
                  ) : (
                    copy.save
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Popup>
  );
}
