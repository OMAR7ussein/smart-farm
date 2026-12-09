// Email texts in both languages. Every email is sent in the recipient's
// chosen language (User.language). {placeholders} are filled by renderEmail.
export const emailTexts = {
  EN: {
    footer: 'Smart Farm — farm and smart irrigation management',
    invite: {
      subject: 'You have been invited to Smart Farm',
      greeting: 'Hello {name},',
      body: '{inviter} created a Smart Farm account for you ({email}). Set your password to start using it.',
      button: 'Set my password',
      expiry: 'This link expires in {days} days. If you were not expecting this invitation, you can ignore this email.',
    },
    passwordReset: {
      subject: 'Reset your Smart Farm password',
      greeting: 'Hello {name},',
      body: 'We received a request to reset the password of your Smart Farm account.',
      button: 'Choose a new password',
      expiry: 'This link expires in {minutes} minutes. If you did not ask for this, ignore this email — your password stays the same.',
    },
  },
  AR: {
    footer: 'Smart Farm — منصة إدارة المزارع والري الذكي',
    invite: {
      subject: 'تمت دعوتك إلى Smart Farm',
      greeting: 'أهلاً {name}،',
      body: 'قام {inviter} بإنشاء حساب لك على Smart Farm ‏({email}). اختر كلمة المرور لتبدأ استخدامه.',
      button: 'اختيار كلمة المرور',
      expiry: 'ينتهي هذا الرابط خلال {days} أيام. إذا لم تكن تتوقع هذه الدعوة يمكنك تجاهل هذه الرسالة.',
    },
    passwordReset: {
      subject: 'إعادة تعيين كلمة مرور Smart Farm',
      greeting: 'أهلاً {name}،',
      body: 'وصلنا طلب لإعادة تعيين كلمة مرور حسابك على Smart Farm.',
      button: 'اختيار كلمة مرور جديدة',
      expiry: 'ينتهي هذا الرابط خلال {minutes} دقيقة. إذا لم تطلب ذلك تجاهل هذه الرسالة وستبقى كلمة مرورك كما هي.',
    },
  },
}
