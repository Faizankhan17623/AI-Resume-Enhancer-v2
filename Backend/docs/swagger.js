// hand-written OpenAPI 3 spec sir — one file is easier to keep in sync than scattering
// JSDoc comments across every route file for ~30 endpoints

const swaggerDocument = {
    openapi: '3.0.3',
    info: {
        title: 'AI Resume Enhancer API',
        version: '1.0.0',
        description: 'REST API for AI-powered resume review, chat coaching, payments, and admin tooling.',
    },
    servers: [{ url: '/api/v1' }],
    components: {
        securitySchemes: {
            bearerAuth: {
                type: 'http',
                scheme: 'bearer',
                bearerFormat: 'JWT',
                description: 'Token can also be sent as an httpOnly "token" cookie set by /Login',
            },
        },
        schemas: {
            SuccessMessage: {
                type: 'object',
                properties: { success: { type: 'boolean' }, message: { type: 'string' } },
            },
            ErrorResponse: {
                type: 'object',
                properties: {
                    success: { type: 'boolean', example: false },
                    message: { type: 'string' },
                },
            },
        },
    },
    security: [{ bearerAuth: [] }],
    tags: [
        { name: 'Auth', description: 'Signup, login, OTP, profile' },
        { name: 'AI Review', description: 'ATS resume review' },
        { name: 'Chat', description: 'AI resume coach chat' },
        { name: 'Resumes', description: 'Saved resume library — save once, reuse across reviews/chats/cover letters' },
        { name: 'Cover Letter', description: 'AI-drafted cover letters (Pro+ feature)' },
        { name: 'Job Search', description: 'Live web job search via Tavily (Pro+ feature)' },
        { name: 'Payment', description: 'Plans and Razorpay checkout' },
        { name: 'Reviews', description: 'Saved review history and PDF export' },
        { name: 'Grammar', description: 'Free grammar/spell pre-check (no AI credit spent)' },
        { name: 'Streak', description: 'Consecutive-day activity streak' },
        { name: 'Leaderboard', description: 'Anonymized top ATS scores' },
        { name: 'Admin', description: 'Admin/support dashboard (role-gated)' },
        { name: 'Announcements', description: 'Site-wide banners' },
        { name: 'Resume Builder', description: 'Template-based resume builder (structured data, not a PDF upload)' },
        { name: 'Job Board', description: 'Recruiter job postings and the public job board' },
        { name: 'Job Applications', description: 'Candidate applications to board jobs, and the recruiter per-applicant actions on them' },
        { name: 'Job Alerts', description: 'Saved candidate search alerts, emailed on new matches' },
        { name: 'Proctored Tests', description: 'Recruiter-authored tests and candidate attempts, with webcam violation logging' },
        { name: 'Interviews', description: 'Recruiter-candidate interview scheduling' },
        { name: 'Recruiter AI', description: 'Recruiter-side AI tools (job descriptions, interview questions, candidate summaries)' },
        { name: 'Recruiter Payment', description: 'Recruiter plans and Razorpay checkout — a separate flow from the User Payment tag' },
        { name: 'Subscriptions', description: 'Recurring Razorpay auto-renewal, for both User and Recruiter accounts' },
        { name: 'Messaging', description: 'Recruiter-candidate per-application chat thread' },
        { name: 'Outreach Message', description: 'AI-drafted recruiter outreach/cold messages (Pro+ feature)' },
        { name: 'Notifications', description: 'In-app notification bell + Web Push subscriptions' },
        { name: 'Testimonials', description: 'User/Recruiter success-story submissions and moderation' },
        { name: 'Reports', description: 'User-submitted bug reports and feature requests' },
        { name: 'Feedback', description: 'In-app star-rating/NPS feedback popup' },
        { name: 'Canned Responses', description: 'Support/Admin reusable reply templates' },
        { name: 'Keyword Bank', description: 'ATS keywords surfaced from a user\'s own reviews, tracked added/ignored/missing' },
        { name: 'Learning Resources', description: 'Real course/tutorial search for a learning roadmap (Pro+ feature)' },
        { name: 'Career', description: 'Career Copilot — application copilot, candidate/job matching, roadmaps, follow-ups, shareable profile' },
        { name: 'Mock Interview', description: 'Structured AI mock interview sessions (ProMax only)' },
        { name: 'Search', description: 'Global command-palette search, scoped by caller role' },
        { name: 'Visitor', description: 'Anonymous first-visit tracking beacon' },
        { name: 'Application Tracker', description: 'The plain Kanban job-application tracker (distinct from Job Applications, which is the job-board apply flow)' },
    ],
    paths: {
        '/Send-otp': {
            post: {
                tags: ['Auth'], summary: 'Send a signup OTP to an email', security: [],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' } }, required: ['email'] } } } },
                responses: { 200: { description: 'OTP sent' }, 401: { description: 'Email already registered' } },
            },
        },
        '/Createuser': {
            post: {
                tags: ['Auth'], summary: 'Register a new user (requires a valid OTP)', security: [],
                requestBody: {
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                properties: {
                                    firstName: { type: 'string' }, lastName: { type: 'string' },
                                    email: { type: 'string' }, password: { type: 'string' },
                                    number: { type: 'string' }, Code: { type: 'string' }, otp: { type: 'string' },
                                },
                                required: ['firstName', 'lastName', 'email', 'password', 'number', 'Code', 'otp'],
                            },
                        },
                    },
                },
                responses: { 201: { description: 'User created' }, 400: { description: 'Missing fields or invalid OTP' }, 409: { description: 'Duplicate field' } },
            },
        },
        '/Login': {
            post: {
                tags: ['Auth'], summary: 'Log in and receive a JWT', security: [],
                description: 'Per-account lockout: 5 consecutive failed attempts locks the account for 15 minutes, on top of the IP-based rate limiter.',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' }, password: { type: 'string' } }, required: ['email', 'password'] } } } },
                responses: { 200: { description: 'Logged in, token + user returned' }, 401: { description: 'Wrong password' }, 404: { description: 'No account with this email' }, 423: { description: 'Account locked from too many failed attempts, try again later' } },
            },
        },
        '/profile': {
            get: {
                tags: ['Auth'], summary: 'Get the logged-in user\'s profile, effective plan, and activity counts',
                responses: { 200: { description: 'Profile data' }, 401: { description: 'Not authenticated' } },
            },
        },
        '/profile/notifications': {
            patch: {
                tags: ['Auth'], summary: 'Update per-type email notification preferences',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { notifyStreak: { type: 'boolean' }, notifyWinBack: { type: 'boolean' }, notifyDigest: { type: 'boolean' } } } } } },
                responses: { 200: { description: 'Updated preferences' }, 400: { description: 'At least one preference is required' } },
            },
        },
        '/profile/onboarding': {
            patch: {
                tags: ['Auth'], summary: 'Mark the dashboard onboarding checklist as complete/dismissed',
                responses: { 200: { description: 'onboardingCompleted set to true' }, 404: { description: 'User not found' } },
            },
        },
        '/Logout': {
            post: {
                tags: ['Auth'], summary: 'Log out and revoke the session server-side',
                description: 'Bumps tokenVersion so the token is invalid everywhere, not just forgotten by this browser.',
                responses: { 200: { description: 'Logged out, cookie cleared' } },
            },
        },
        '/auth/google': {
            get: { tags: ['Auth'], summary: 'Start the Google OAuth login redirect flow', security: [], responses: { 302: { description: 'Redirect to Google' } } },
        },
        '/auth/google/callback': {
            get: { tags: ['Auth'], summary: 'Google OAuth callback, redirects to the frontend with a one-time code', security: [], responses: { 302: { description: 'Redirect to /oauth/complete' } } },
        },
        '/auth/google/exchange': {
            post: {
                tags: ['Auth'], summary: 'Trade the one-time OAuth code for a real JWT', security: [],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { code: { type: 'string' } } } } } },
                responses: { 200: { description: 'Logged in, token + user returned' }, 400: { description: 'Invalid or expired code' } },
            },
        },
        '/auth/github': {
            get: { tags: ['Auth'], summary: 'Start the GitHub OAuth login redirect flow', security: [], responses: { 302: { description: 'Redirect to GitHub' } } },
        },
        '/auth/github/callback': {
            get: { tags: ['Auth'], summary: 'GitHub OAuth callback, redirects to the frontend with a one-time code', security: [], responses: { 302: { description: 'Redirect to /oauth/complete' } } },
        },
        '/auth/github/exchange': {
            post: {
                tags: ['Auth'], summary: 'Trade the one-time OAuth code for a real JWT', security: [],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { code: { type: 'string' } } } } } },
                responses: { 200: { description: 'Logged in, token + user returned' }, 400: { description: 'Invalid or expired code' } },
            },
        },
        '/forgot-password': {
            post: {
                tags: ['Auth'], summary: 'Email a password-reset link', security: [],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' } }, required: ['email'] } } } },
                responses: { 200: { description: 'Reset email sent (if the account exists)' } },
            },
        },
        '/reset-password': {
            post: {
                tags: ['Auth'], summary: 'Set a new password using the emailed reset token', security: [],
                description: 'Enforces the same password policy as signup.',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { token: { type: 'string' }, newPassword: { type: 'string' }, confirmNewPassword: { type: 'string' } }, required: ['token', 'newPassword', 'confirmNewPassword'] } } } },
                responses: { 200: { description: 'Password reset' }, 400: { description: 'Invalid/expired token or passwords do not match' } },
            },
        },
        '/device-alert/resolve': {
            post: {
                tags: ['Auth'], summary: 'Confirm or deny a new-device login alert from the emailed link', security: [],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { token: { type: 'string' }, action: { type: 'string', enum: ['confirm', 'deny'] } }, required: ['token', 'action'] } } } },
                responses: { 200: { description: 'Alert resolved' }, 400: { description: 'Invalid/expired token' } },
            },
        },
        '/change-password': {
            put: {
                tags: ['Auth'], summary: 'Change the logged-in user\'s password',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { oldPassword: { type: 'string' }, newPassword: { type: 'string' }, confirmNewPassword: { type: 'string' } }, required: ['oldPassword', 'newPassword', 'confirmNewPassword'] } } } },
                responses: { 200: { description: 'Password changed' }, 400: { description: 'Wrong current password or passwords do not match' } },
            },
        },
        '/delete-account': {
            delete: {
                tags: ['Auth'], summary: 'Schedule the logged-in user\'s account for deletion',
                responses: { 200: { description: 'Account scheduled for deletion' } },
            },
        },
        '/profile/first-name': {
            patch: {
                tags: ['Auth'], summary: 'Update the logged-in user\'s first name',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { firstName: { type: 'string' } }, required: ['firstName'] } } } },
                responses: { 200: { description: 'Updated' } },
            },
        },
        '/profile/last-name': {
            patch: {
                tags: ['Auth'], summary: 'Update the logged-in user\'s last name',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { lastName: { type: 'string' } }, required: ['lastName'] } } } },
                responses: { 200: { description: 'Updated' } },
            },
        },
        '/profile/email': {
            patch: {
                tags: ['Auth'], summary: 'Update the logged-in user\'s email (re-authenticates with current password)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' }, currentPassword: { type: 'string' } }, required: ['email', 'currentPassword'] } } } },
                responses: { 200: { description: 'Updated' }, 401: { description: 'Wrong current password' } },
            },
        },
        '/profile/number': {
            patch: {
                tags: ['Auth'], summary: 'Update the logged-in user\'s phone number (re-authenticates with current password)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { number: { type: 'string' }, CountryCode: { type: 'string' }, currentPassword: { type: 'string' } }, required: ['number', 'currentPassword'] } } } },
                responses: { 200: { description: 'Updated' }, 401: { description: 'Wrong current password' } },
            },
        },
        '/recruiter-applications': {
            post: {
                tags: ['Auth'], summary: 'Apply for Recruiter access (User only)',
                description: 'Account stays locked (see isApprovedRecruiter) until an Admin approves it.',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { companyName: { type: 'string' }, companyWebsite: { type: 'string' }, companySize: { type: 'string' }, location: { type: 'string' }, hiringNeeds: { type: 'string' } }, required: ['companyName', 'companyWebsite', 'companySize', 'location', 'hiringNeeds'] } } } },
                responses: { 200: { description: 'Application submitted' }, 400: { description: 'Missing fields' } },
            },
        },
        '/appeal-suspension': {
            post: {
                tags: ['Auth'], summary: 'Submit an appeal for a suspended account',
                description: 'The one route a banned account can still reach — exempted from the ban block.',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { message: { type: 'string' } }, required: ['message'] } } } },
                responses: { 200: { description: 'Appeal submitted' } },
            },
        },
        '/profile/export': {
            get: { tags: ['Auth'], summary: 'GDPR-style self-service dump of the logged-in user\'s own data', responses: { 200: { description: 'Full data export' } } },
        },
        '/referral/stats': {
            get: { tags: ['Auth'], summary: 'The Account page\'s "Invite friends" card data', responses: { 200: { description: 'Referral code + summary counts' } } },
        },
        '/referral/history': {
            get: { tags: ['Auth'], summary: 'Full referral invite list with week/month/year/custom totals', responses: { 200: { description: 'Referral history' } } },
        },
        '/credit-history': {
            get: { tags: ['Auth'], summary: 'Bonus credit history — Admin/Support grants plus the user\'s own referral-signup bonus', responses: { 200: { description: 'Credit history entries' } } },
        },
        '/response': {
            post: {
                tags: ['AI Review'], summary: 'Upload a resume PDF + job description for an AI ATS review (consumes a credit)',
                description: 'Response also includes formattingCheck — a deterministic scan (multi-column layout, embedded images, missing text layer, non-standard fonts) for structural issues that break real ATS parsers, separate from the AI\'s subjective review.',
                requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { resume: { type: 'string', format: 'binary' }, jd: { type: 'string' } } } } } },
                responses: { 200: { description: 'AI review generated and saved, includes formattingCheck' }, 400: { description: 'Out of credits / bad input' } },
            },
        },
        '/response/from-resume/{resumeId}': {
            post: {
                tags: ['AI Review'], summary: 'Run an AI ATS review using a previously saved resume (consumes a credit)',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { jd: { type: 'string' } } } } } },
                responses: { 200: { description: 'AI review generated and saved, includes the saved resume\'s formattingCheck' }, 404: { description: 'Saved resume not found' } },
            },
        },
        '/chat': {
            post: {
                tags: ['Chat'], summary: 'Start a new AI coach chat with a resume + job description (consumes a credit)',
                responses: { 201: { description: 'Chat created' } },
            },
            get: {
                tags: ['Chat'], summary: 'List the logged-in user\'s chats',
                responses: { 200: { description: 'Chat list' } },
            },
        },
        '/chat/{chatId}': {
            get: {
                tags: ['Chat'], summary: 'Get a single chat with full message history',
                parameters: [{ name: 'chatId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Chat detail' }, 404: { description: 'Not found' } },
            },
            delete: {
                tags: ['Chat'], summary: 'Delete a chat',
                parameters: [{ name: 'chatId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Deleted' } },
            },
        },
        '/chat/{chatId}/message': {
            post: {
                tags: ['Chat'], summary: 'Send a message in an existing chat (plan-limited)',
                parameters: [{ name: 'chatId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { message: { type: 'string' } } } } } },
                responses: { 200: { description: 'AI reply appended' }, 400: { description: 'Message cap reached for this plan' } },
            },
        },
        '/resumes': {
            post: {
                tags: ['Resumes'], summary: 'Save a parsed resume to the library for reuse (no AI call, no credit spent)',
                description: 'Also runs a one-time structural ATS formatting scan (formattingCheck) on the PDF, reused by every future review run against this saved resume.',
                requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { PDf: { type: 'string', format: 'binary' }, label: { type: 'string' } }, required: ['PDf'] } } } },
                responses: { 201: { description: 'Resume saved, includes formattingCheck' }, 400: { description: 'Missing/invalid file' } },
            },
            get: {
                tags: ['Resumes'], summary: 'List the logged-in user\'s saved resumes (newest first)',
                responses: { 200: { description: 'Resume list (label/filename/isDefault, no text)' } },
            },
        },
        '/resumes/{resumeId}': {
            patch: {
                tags: ['Resumes'], summary: 'Rename a saved resume or set it as the default',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { label: { type: 'string' }, isDefault: { type: 'boolean' } } } } } },
                responses: { 200: { description: 'Resume updated' }, 404: { description: 'Not found' } },
            },
            delete: {
                tags: ['Resumes'], summary: 'Delete a saved resume (promotes the next most recent to default, if the deleted one was it)',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Deleted' }, 404: { description: 'Not found' } },
            },
        },
        '/built-resumes': {
            post: {
                tags: ['Resume Builder'], summary: 'Create a new template-based resume (usually right after picking a template)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { templateId: { type: 'string' } }, required: ['templateId'] } } } },
                responses: { 201: { description: 'Resume created' }, 400: { description: 'No template selected' } },
            },
            get: {
                tags: ['Resume Builder'], summary: 'List the logged-in user\'s built resumes (most recently edited first)',
                responses: { 200: { description: 'Resume list (title/templateId/dates only)' } },
            },
        },
        '/built-resumes/generate': {
            post: {
                tags: ['Resume Builder'], summary: 'AI-draft a full resume from the candidate\'s raw description (consumes a credit)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { rawInfo: { type: 'string' }, targetRole: { type: 'string' }, templateId: { type: 'string' } }, required: ['rawInfo', 'templateId'] } } } },
                responses: { 201: { description: 'Resume generated' }, 403: { description: 'Out of credits' } },
            },
        },
        '/built-resumes/tailor': {
            post: {
                tags: ['Resume Builder'], summary: 'AI-rewrite an uploaded old resume tailored to a target JD (consumes a credit)',
                requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { PDf: { type: 'string', format: 'binary' }, jd: { type: 'string' }, templateId: { type: 'string' } }, required: ['PDf', 'jd', 'templateId'] } } } },
                responses: { 201: { description: 'Resume tailored' }, 403: { description: 'Out of credits' } },
            },
        },
        '/built-resumes/{resumeId}': {
            get: {
                tags: ['Resume Builder'], summary: 'Full structured data for one built resume (for the editor/preview)',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Full resume document' }, 404: { description: 'Not found' } },
            },
            put: {
                tags: ['Resume Builder'], summary: 'Full-document save (used by the builder\'s autosave)',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Resume saved' }, 404: { description: 'Not found' } },
            },
            delete: {
                tags: ['Resume Builder'], summary: 'Delete a built resume',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Deleted' }, 404: { description: 'Not found' } },
            },
        },
        '/built-resumes/{resumeId}/review': {
            post: {
                tags: ['Resume Builder'], summary: 'Score a built resume against a JD through the same AI Review pipeline as an uploaded PDF (consumes a credit)',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { jd: { type: 'string' } }, required: ['jd'] } } } },
                responses: { 200: { description: 'ATS review, same shape as /response' }, 403: { description: 'Out of credits' }, 404: { description: 'Not found' } },
            },
        },
        '/built-resumes/{resumeId}/docx': {
            get: {
                tags: ['Resume Builder'], summary: 'Export a built resume as an ATS-safe .docx file (single column, no images, real text)',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'docx stream', content: { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {} } }, 404: { description: 'Not found' } },
            },
        },
        '/built-resumes/{resumeId}/photo': {
            post: {
                tags: ['Resume Builder'], summary: 'Upload/replace the headshot photo for templates that render one (stored on Cloudinary)',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { photo: { type: 'string', format: 'binary' } } } } } },
                responses: { 200: { description: 'photoUrl saved' }, 400: { description: 'Missing/invalid file' }, 404: { description: 'Not found' } },
            },
            delete: {
                tags: ['Resume Builder'], summary: 'Remove the headshot photo (template falls back to no-photo layout)',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Removed' }, 404: { description: 'Not found' } },
            },
        },
        '/built-resumes/{resumeId}/versions': {
            get: {
                tags: ['Resume Builder'], summary: 'List saved autosave snapshots for a built resume, newest first (no bodies)',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Version list (title/savedAt only)' }, 404: { description: 'Not found' } },
            },
        },
        '/built-resumes/{resumeId}/versions/{versionId}': {
            get: {
                tags: ['Resume Builder'], summary: 'Get one full saved version snapshot (for comparing against the current document)',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'versionId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Full snapshot' }, 404: { description: 'Not found' } },
            },
        },
        '/built-resumes/{resumeId}/versions/{versionId}/restore': {
            post: {
                tags: ['Resume Builder'], summary: 'Restore a built resume\'s content to a saved version (template/color/photo stay as-is)',
                description: 'Saves a fresh snapshot of the current content first, so the restore itself is undoable.',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'versionId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Restored' }, 404: { description: 'Not found' } },
            },
        },
        '/built-resumes/{resumeId}/duplicate': {
            post: {
                tags: ['Resume Builder'], summary: 'Clone a built resume (content/template/color/photo, not version history)',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 201: { description: 'Duplicate created' }, 404: { description: 'Not found' } },
            },
        },
        '/built-resumes/{resumeId}/portfolio-share': {
            post: {
                tags: ['Resume Builder'], summary: 'Toggle a built resume\'s public portfolio link on/off',
                parameters: [{ name: 'resumeId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'isPublic + shareId (when public)' }, 404: { description: 'Not found' } },
            },
        },
        '/public/built-resumes/{shareId}': {
            get: {
                tags: ['Resume Builder'], summary: 'Public portfolio page for a shared built resume (no auth, safe subset only)', security: [],
                parameters: [{ name: 'shareId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Public portfolio data' }, 404: { description: 'Not found or no longer public' } },
            },
        },
        '/cover-letter': {
            post: {
                tags: ['Cover Letter'], summary: 'Generate an AI-drafted cover letter from a resume PDF + JD (Pro+ feature)',
                requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { PDf: { type: 'string', format: 'binary' }, jd: { type: 'string' } }, required: ['PDf', 'jd'] } } } },
                responses: { 200: { description: 'Cover letter generated and saved' }, 400: { description: 'Missing file or JD' }, 403: { description: 'Basic plan — upgrade required' } },
            },
            get: {
                tags: ['Cover Letter'], summary: 'List the logged-in user\'s saved cover letters (newest first)',
                responses: { 200: { description: 'Cover letter list' } },
            },
        },
        '/cover-letter/{coverLetterId}': {
            get: {
                tags: ['Cover Letter'], summary: 'Get one saved cover letter',
                parameters: [{ name: 'coverLetterId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Cover letter detail' }, 404: { description: 'Not found' } },
            },
        },
        '/outreach-message': {
            post: {
                tags: ['Outreach Message'], summary: 'Generate an AI-drafted outreach/cold message from a resume PDF + JD (Pro+ feature, consumes a credit)',
                requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { PDf: { type: 'string', format: 'binary' }, jd: { type: 'string' } }, required: ['PDf', 'jd'] } } } },
                responses: { 201: { description: 'Outreach message generated and saved' }, 403: { description: 'Basic plan — upgrade required' } },
            },
            get: {
                tags: ['Outreach Message'], summary: 'List the logged-in user\'s saved outreach messages',
                responses: { 200: { description: 'Outreach message list' } },
            },
        },
        '/outreach-message/{outreachMessageId}': {
            get: {
                tags: ['Outreach Message'], summary: 'Get one saved outreach message',
                parameters: [{ name: 'outreachMessageId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Outreach message detail' }, 404: { description: 'Not found' } },
            },
        },
        '/job-search': {
            post: {
                tags: ['Job Search'], summary: 'Search the live web for job postings matching a query, via Tavily (Pro+ feature)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } } } },
                responses: { 200: { description: 'Job results (title/url/snippet/score)' }, 400: { description: 'Missing query' }, 403: { description: 'Basic plan — upgrade required' } },
            },
        },
        '/learning-resources': {
            post: {
                tags: ['Learning Resources'], summary: 'Search for real course/tutorial results for a learning-roadmap query (Pro+ feature)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } } } },
                responses: { 200: { description: 'Resource results (title/url/snippet)' }, 400: { description: 'Missing query' }, 403: { description: 'Basic plan — upgrade required' } },
            },
        },
        '/mock-interview': {
            post: {
                tags: ['Mock Interview'], summary: 'Start a structured AI mock interview session from a resume PDF + JD (ProMax only)',
                requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { PDf: { type: 'string', format: 'binary' }, jd: { type: 'string' } }, required: ['PDf', 'jd'] } } } },
                responses: { 201: { description: 'Session started, first question returned' }, 403: { description: 'ProMax plan required' } },
            },
            get: {
                tags: ['Mock Interview'], summary: 'List the logged-in user\'s mock interview sessions',
                responses: { 200: { description: 'Session list' } },
            },
        },
        '/mock-interview/{sessionId}': {
            get: {
                tags: ['Mock Interview'], summary: 'Get one mock interview session with full Q&A history',
                parameters: [{ name: 'sessionId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Session detail' }, 404: { description: 'Not found' } },
            },
            delete: {
                tags: ['Mock Interview'], summary: 'Delete a mock interview session',
                parameters: [{ name: 'sessionId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Deleted' }, 404: { description: 'Not found' } },
            },
        },
        '/mock-interview/{sessionId}/answer': {
            post: {
                tags: ['Mock Interview'], summary: 'Submit an answer and get the next AI-generated question',
                parameters: [{ name: 'sessionId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] } } } },
                responses: { 200: { description: 'Next question, or final feedback if the session is complete' }, 404: { description: 'Not found' } },
            },
        },
        '/keyword-bank': {
            get: {
                tags: ['Keyword Bank'], summary: 'List ATS keywords surfaced from the logged-in user\'s own reviews',
                description: 'Synced automatically whenever a review runs — no AI call happens in this route itself.',
                responses: { 200: { description: 'Keyword items with status (added/ignored/missing)' } },
            },
        },
        '/keyword-bank/{itemId}': {
            patch: {
                tags: ['Keyword Bank'], summary: 'Update one keyword\'s status',
                parameters: [{ name: 'itemId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string', enum: ['added', 'ignored', 'missing'] } }, required: ['status'] } } } },
                responses: { 200: { description: 'Updated' }, 404: { description: 'Not found' } },
            },
        },
        '/payment/plans': {
            get: {
                tags: ['Payment'], summary: 'List the three plans (public)', security: [],
                responses: { 200: { description: 'Basic, Pro, ProMax configs' } },
            },
        },
        '/payment/create-order': {
            post: {
                tags: ['Payment'], summary: 'Create a Razorpay order for Pro or ProMax',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { plan: { type: 'string', enum: ['Pro', 'ProMax'] } } } } } },
                responses: { 200: { description: 'Order created, sets a 30-minute payment-session cookie' }, 400: { description: 'Invalid plan' } },
            },
        },
        '/payment/verify': {
            post: {
                tags: ['Payment'], summary: 'Verify a Razorpay payment signature and unlock the plan',
                requestBody: {
                    content: {
                        'application/json': {
                            schema: {
                                type: 'object',
                                properties: {
                                    razorpay_order_id: { type: 'string' },
                                    razorpay_payment_id: { type: 'string' },
                                    razorpay_signature: { type: 'string' },
                                },
                            },
                        },
                    },
                },
                responses: { 200: { description: 'Payment verified, plan unlocked' }, 400: { description: 'Signature mismatch or expired session' } },
            },
        },
        '/payment/history': {
            get: {
                tags: ['Payment'], summary: 'The logged-in user\'s payment history',
                responses: { 200: { description: 'Payment list' } },
            },
        },
        '/payment/webhook': {
            post: {
                tags: ['Payment'], summary: 'Razorpay server-to-server payment webhook', security: [],
                description: 'No Auth — Razorpay is not a logged-in user. Trust comes entirely from the HMAC signature over the raw request body.',
                responses: { 200: { description: 'Acknowledged' }, 400: { description: 'Signature mismatch' } },
            },
        },
        '/recruiter/payment/plans': {
            get: {
                tags: ['Recruiter Payment'], summary: 'List the Recruiter plans (public)', security: [],
                responses: { 200: { description: 'Pro, ProMax configs' } },
            },
        },
        '/recruiter/payment/create-order': {
            post: {
                tags: ['Recruiter Payment'], summary: 'Create a Razorpay order for a Recruiter Pro/ProMax plan (Approved recruiter only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { plan: { type: 'string', enum: ['Pro', 'ProMax'] }, billingCycle: { type: 'string', enum: ['monthly', 'yearly'] } }, required: ['plan', 'billingCycle'] } } } },
                responses: { 200: { description: 'Order created' }, 400: { description: 'Invalid plan' }, 403: { description: 'Recruiter not approved' } },
            },
        },
        '/recruiter/payment/verify': {
            post: {
                tags: ['Recruiter Payment'], summary: 'Verify a Recruiter Razorpay payment signature and unlock the plan',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { razorpay_order_id: { type: 'string' }, razorpay_payment_id: { type: 'string' }, razorpay_signature: { type: 'string' } } } } } },
                responses: { 200: { description: 'Payment verified, plan unlocked' }, 400: { description: 'Signature mismatch or expired session' } },
            },
        },
        '/recruiter/payment/history': {
            get: {
                tags: ['Recruiter Payment'], summary: 'The logged-in recruiter\'s payment history',
                responses: { 200: { description: 'Payment list' } },
            },
        },
        '/recruiter/payment/webhook': {
            post: {
                tags: ['Recruiter Payment'], summary: 'Razorpay server-to-server Recruiter payment webhook', security: [],
                description: 'No Auth — Razorpay is not a logged-in user. Trust comes entirely from the HMAC signature over the raw request body.',
                responses: { 200: { description: 'Acknowledged' }, 400: { description: 'Signature mismatch' } },
            },
        },
        '/subscriptions': {
            post: {
                tags: ['Subscriptions'], summary: 'Create a recurring Razorpay subscription for Pro/ProMax (User or approved Recruiter)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { scope: { type: 'string', enum: ['User', 'Recruiter'] }, plan: { type: 'string', enum: ['Pro', 'ProMax'] }, billingCycle: { type: 'string', enum: ['monthly', 'yearly'] } }, required: ['scope', 'plan', 'billingCycle'] } } } },
                responses: { 200: { description: 'Subscription created' }, 403: { description: 'Recruiter not approved' } },
            },
        },
        '/subscriptions/verify': {
            post: {
                tags: ['Subscriptions'], summary: 'Verify a Razorpay subscription payment signature and activate auto-renewal',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { razorpay_payment_id: { type: 'string' }, razorpay_subscription_id: { type: 'string' }, razorpay_signature: { type: 'string' } } } } } },
                responses: { 200: { description: 'Subscription verified and activated' }, 400: { description: 'Signature mismatch' } },
            },
        },
        '/subscriptions/cancel': {
            post: {
                tags: ['Subscriptions'], summary: 'Cancel the logged-in account\'s active auto-renewing subscription',
                responses: { 200: { description: 'Cancelled (stays active until the current period ends)' } },
            },
        },
        '/subscriptions/mine': {
            get: {
                tags: ['Subscriptions'], summary: 'The logged-in account\'s current subscription status',
                responses: { 200: { description: 'Subscription detail, or none' } },
            },
        },
        '/subscriptions/webhook': {
            post: {
                tags: ['Subscriptions'], summary: 'Razorpay server-to-server subscription webhook', security: [],
                description: 'No Auth — Razorpay is not a logged-in user. Trust comes entirely from the HMAC signature over the raw request body.',
                responses: { 200: { description: 'Acknowledged' }, 400: { description: 'Signature mismatch' } },
            },
        },
        '/reviews': {
            get: { tags: ['Reviews'], summary: 'List the logged-in user\'s saved reviews', responses: { 200: { description: 'Review list' } } },
        },
        '/reviews/progress': {
            get: { tags: ['Reviews'], summary: 'Score-over-time progress data', responses: { 200: { description: 'Progress points + stats' } } },
        },
        '/reviews/{reviewId}': {
            get: {
                tags: ['Reviews'], summary: 'Get one full saved review',
                parameters: [{ name: 'reviewId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Review detail' }, 404: { description: 'Not found' } },
            },
        },
        '/reviews/{reviewId}/pdf': {
            get: {
                tags: ['Reviews'], summary: 'Download the review as a PDF (Pro/ProMax only)',
                parameters: [{ name: 'reviewId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'PDF stream', content: { 'application/pdf': {} } }, 403: { description: 'Plan does not include PDF export' } },
            },
        },
        '/reviews/{reviewId}/share': {
            post: {
                tags: ['Reviews'], summary: 'Toggle a review\'s public share link on/off',
                parameters: [{ name: 'reviewId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { audience: { type: 'string', enum: ['friend', 'recruiter'] } } } } } },
                responses: { 200: { description: 'isPublic + shareId (when public)' }, 404: { description: 'Not found' } },
            },
        },
        '/reviews/{reviewId}/share-audience': {
            patch: {
                tags: ['Reviews'], summary: 'Change who an already-shared review link is framed for, without re-toggling it off/on',
                parameters: [{ name: 'reviewId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { audience: { type: 'string', enum: ['friend', 'recruiter'] } }, required: ['audience'] } } } },
                responses: { 200: { description: 'Updated' }, 400: { description: 'Invalid audience' }, 404: { description: 'Not found or not currently shared' } },
            },
        },
        '/public/reviews/{shareId}': {
            get: {
                tags: ['Reviews'], summary: 'Public summary card for a shared review (no auth, safe subset only)', security: [],
                parameters: [{ name: 'shareId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Public report summary' }, 404: { description: 'Not found or no longer public' } },
            },
        },
        '/grammar-check': {
            post: {
                tags: ['Grammar'], summary: 'Free spelling/style pre-check on an uploaded resume PDF (no AI credit spent)',
                requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { PDf: { type: 'string', format: 'binary' } }, required: ['PDf'] } } } },
                responses: { 200: { description: 'issues + a text-quality score' }, 400: { description: 'Missing/invalid file' } },
            },
        },
        '/streak': {
            get: { tags: ['Streak'], summary: 'The logged-in user\'s current/longest streak', responses: { 200: { description: 'Streak info' } } },
        },
        '/leaderboard': {
            get: { tags: ['Leaderboard'], summary: 'Anonymized top ATS scores across all users', responses: { 200: { description: 'Leaderboard rows' } } },
        },
        '/leaderboard/weekly-reviews': {
            get: { tags: ['Leaderboard'], summary: 'Anonymized most-active-this-week board (review count, last 7 days)', responses: { 200: { description: 'Leaderboard rows' } } },
        },
        '/leaderboard/streaks': {
            get: { tags: ['Leaderboard'], summary: 'Anonymized longest current activity streaks', responses: { 200: { description: 'Leaderboard rows' } } },
        },
        '/jobs': {
            post: {
                tags: ['Job Board'], summary: 'Create a draft job posting (Approved recruiter only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { companyName: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, location: { type: 'string' }, employmentType: { type: 'string' }, skills: { type: 'array', items: { type: 'string' } }, compensationType: { type: 'string', enum: ['paid', 'unpaid'] }, ctcMin: { type: 'number' }, ctcMax: { type: 'number' }, interviewEligibilityMinScore: { type: 'number' } }, required: ['companyName', 'title', 'description'] } } } },
                responses: { 201: { description: 'Draft job created' }, 400: { description: 'Invalid body' }, 403: { description: 'Recruiter not approved' } },
            },
        },
        '/jobs/mine': {
            get: { tags: ['Job Board'], summary: 'List the logged-in recruiter\'s own job postings (Approved recruiter only)', responses: { 200: { description: 'Job list' } } },
        },
        '/jobs/close-expired': {
            post: { tags: ['Job Board'], summary: 'Close this recruiter\'s own jobs past their expiry, without waiting for the hourly cron (Approved recruiter only)', responses: { 200: { description: 'Count of jobs closed' } } },
        },
        '/jobs/analytics-overview': {
            get: { tags: ['Job Board'], summary: 'Cross-job funnel analytics for every job this recruiter owns (Approved recruiter only)', responses: { 200: { description: 'Aggregate funnel stats' } } },
        },
        '/jobs/saved': {
            get: { tags: ['Job Board'], summary: 'List the logged-in candidate\'s saved jobs', responses: { 200: { description: 'Saved job list' } } },
        },
        '/jobs/{jobId}': {
            get: {
                tags: ['Job Board'], summary: 'Full job detail, recruiter-owned view (Approved recruiter only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Job document' }, 404: { description: 'Not found' } },
            },
            patch: {
                tags: ['Job Board'], summary: 'Update a draft job posting (Approved recruiter only, draft only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { companyName: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, visibility: { type: 'string', enum: ['public', 'invite_only'] } } } } } },
                responses: { 200: { description: 'Updated' }, 403: { description: 'Not a draft' }, 404: { description: 'Not found' } },
            },
            delete: {
                tags: ['Job Board'], summary: 'Delete a job posting and its applications (Approved recruiter only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Deleted' }, 404: { description: 'Not found' } },
            },
        },
        '/jobs/{jobId}/interview-eligibility': {
            patch: {
                tags: ['Job Board'], summary: 'Set/clear the minimum test score required before a candidate is interview-eligible (Approved recruiter only, any job status)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { interviewEligibilityMinScore: { type: 'number' } } } } } },
                responses: { 200: { description: 'Updated' }, 404: { description: 'Not found' } },
            },
        },
        '/jobs/{jobId}/applicants': {
            get: {
                tags: ['Job Board'], summary: 'List every candidate who applied to this job (Approved recruiter only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Applicant list' }, 404: { description: 'Not found' } },
            },
        },
        '/jobs/{jobId}/applicants/bulk-invite': {
            post: {
                tags: ['Job Board'], summary: 'Invite several applicants to this job\'s test in one call (Approved recruiter only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { applicationIds: { type: 'array', items: { type: 'string' } } }, required: ['applicationIds'] } } } },
                responses: { 200: { description: 'Invited (stale rows skipped, not a hard failure)' }, 404: { description: 'Not found' } },
            },
        },
        '/jobs/{jobId}/applicants/bulk-status': {
            patch: {
                tags: ['Job Board'], summary: 'Hire/reject several test-completed applicants for this job in one call (Approved recruiter only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { applicationIds: { type: 'array', items: { type: 'string' } }, status: { type: 'string', enum: ['hired', 'rejected'] } }, required: ['applicationIds', 'status'] } } } },
                responses: { 200: { description: 'Updated (stale rows skipped, not a hard failure)' }, 404: { description: 'Not found' } },
            },
        },
        '/jobs/{jobId}/analytics': {
            get: {
                tags: ['Job Board'], summary: 'Per-job funnel analytics — views, applications, invited, test-completed, hired/rejected (Approved recruiter only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Funnel + test-performance stats' }, 404: { description: 'Not found' } },
            },
        },
        '/jobs/{jobId}/publish': {
            post: {
                tags: ['Job Board'], summary: 'Publish a draft job to the public board (Approved recruiter only, compensation required)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Published' }, 400: { description: 'Missing required fields, e.g. compensation' }, 404: { description: 'Not found' } },
            },
        },
        '/jobs/{jobId}/close': {
            post: {
                tags: ['Job Board'], summary: 'Stop accepting new applications on a job (existing applications untouched) (Approved recruiter only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Closed' }, 404: { description: 'Not found' } },
            },
        },
        '/jobs/{jobId}/invite': {
            post: {
                tags: ['Job Board'], summary: 'Invite one email address to an invite-only job (Approved recruiter only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { email: { type: 'string' } }, required: ['email'] } } } },
                responses: { 200: { description: 'Invite sent' }, 404: { description: 'Not found' } },
            },
        },
        '/jobs/{jobId}/invites': {
            get: {
                tags: ['Job Board'], summary: 'List invites sent for an invite-only job (Approved recruiter only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Invite list' }, 404: { description: 'Not found' } },
            },
        },
        '/jobs/{jobId}/save': {
            patch: {
                tags: ['Job Board'], summary: 'Toggle a job as saved/unsaved for the logged-in candidate',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Toggled' }, 404: { description: 'Not found' } },
            },
        },
        '/public/jobs': {
            get: { tags: ['Job Board'], summary: 'Paginated public job board (search/location/employmentType/skill filters)', security: [], responses: { 200: { description: 'Job list' } } },
        },
        '/public/jobs/invite/{token}': {
            get: {
                tags: ['Job Board'], summary: 'Resolve an invite token to its invite-only job', security: [],
                parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Job detail' }, 404: { description: 'Invalid or expired invite' } },
            },
        },
        '/public/jobs/{jobId}': {
            get: {
                tags: ['Job Board'], summary: 'Single published job, public detail view', security: [],
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Job detail' }, 404: { description: 'Not found or not published' } },
            },
        },
        '/jobs/{jobId}/apply': {
            post: {
                tags: ['Job Applications'], summary: 'Apply to a job with a structured application form + resume PDF (User only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                description: 'Sent as multipart/form-data: the resume rides as req.files.resume, the structured fields (experienceLevel, address, expectedSalary, education/workHistory, etc.) ride as a single JSON-stringified "data" field.',
                requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { resume: { type: 'string', format: 'binary' }, data: { type: 'string' } }, required: ['resume', 'data'] } } } },
                responses: { 201: { description: 'Application created, AI fit-score computed' }, 400: { description: 'Invalid form data' }, 404: { description: 'Job not found' } },
            },
        },
        '/job-applications/mine': {
            get: { tags: ['Job Applications'], summary: 'List the logged-in candidate\'s own applications', responses: { 200: { description: 'Application list' } } },
        },
        '/job-applications/{applicationId}/invite': {
            post: {
                tags: ['Job Applications'], summary: 'Invite one applicant to the job\'s test (Approved recruiter only)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Invited' }, 404: { description: 'Not found' } },
            },
        },
        '/job-applications/{applicationId}/shortlist': {
            patch: {
                tags: ['Job Applications'], summary: 'Toggle shortlisted flag on an applicant (Approved recruiter only, any status)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Toggled' }, 404: { description: 'Not found' } },
            },
        },
        '/job-applications/{applicationId}/notes': {
            patch: {
                tags: ['Job Applications'], summary: 'Set the recruiter\'s private notes on one applicant, never shown to the candidate (Approved recruiter only)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { notes: { type: 'string' } } } } } },
                responses: { 200: { description: 'Updated' }, 404: { description: 'Not found' } },
            },
        },
        '/job-applications/{applicationId}/status': {
            patch: {
                tags: ['Job Applications'], summary: 'Hire or reject an applicant, at any stage (Approved recruiter only)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string', enum: ['hired', 'rejected'] } }, required: ['status'] } } } },
                responses: { 200: { description: 'Updated' }, 404: { description: 'Not found' } },
            },
        },
        '/job-alerts': {
            post: {
                tags: ['Job Alerts'], summary: 'Create a saved job search alert (User only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { keywords: { type: 'string' }, location: { type: 'string' }, employmentType: { type: 'string' } }, required: ['keywords'] } } } },
                responses: { 201: { description: 'Alert created' }, 400: { description: 'Missing keywords' } },
            },
            get: {
                tags: ['Job Alerts'], summary: 'List the logged-in user\'s saved job alerts',
                responses: { 200: { description: 'Alert list' } },
            },
        },
        '/job-alerts/{alertId}': {
            patch: {
                tags: ['Job Alerts'], summary: 'Activate/deactivate a saved job alert',
                parameters: [{ name: 'alertId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { active: { type: 'boolean' } } } } } },
                responses: { 200: { description: 'Updated' }, 404: { description: 'Not found' } },
            },
            delete: {
                tags: ['Job Alerts'], summary: 'Delete a saved job alert',
                parameters: [{ name: 'alertId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Deleted' }, 404: { description: 'Not found' } },
            },
        },
        '/tests': {
            post: {
                tags: ['Proctored Tests'], summary: 'Create a proctored test for a job (Approved recruiter only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { job: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' }, questions: { type: 'array', items: { type: 'object' } }, totalMarks: { type: 'number' }, timeLimitMinutes: { type: 'number' }, maxViolations: { type: 'number' } }, required: ['job', 'title', 'questions', 'totalMarks', 'timeLimitMinutes'] } } } },
                responses: { 201: { description: 'Test created' }, 400: { description: 'Question marks don\'t sum to totalMarks, or invalid body' } },
            },
            get: {
                tags: ['Proctored Tests'], summary: 'List the logged-in recruiter\'s own tests (Approved recruiter only)',
                responses: { 200: { description: 'Test list' } },
            },
        },
        '/tests/{testId}': {
            get: {
                tags: ['Proctored Tests'], summary: 'Full test detail including questions/answer key (Approved recruiter only)',
                parameters: [{ name: 'testId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Test document' }, 404: { description: 'Not found' } },
            },
            patch: {
                tags: ['Proctored Tests'], summary: 'Update a test (Approved recruiter only, draft only — same rule as a draft job)',
                parameters: [{ name: 'testId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Updated' }, 403: { description: 'Not a draft' }, 404: { description: 'Not found' } },
            },
        },
        '/tests/{testId}/publish': {
            post: {
                tags: ['Proctored Tests'], summary: 'Publish a test so it can be attempted (Approved recruiter only)',
                parameters: [{ name: 'testId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Published' }, 404: { description: 'Not found' } },
            },
        },
        '/tests/{testId}/attempts': {
            get: {
                tags: ['Proctored Tests'], summary: 'List every candidate\'s attempts on this test (Approved recruiter only)',
                parameters: [{ name: 'testId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Attempt list' }, 404: { description: 'Not found' } },
            },
        },
        '/test-attempts/speed-probe': {
            get: { tags: ['Proctored Tests'], summary: 'Lightweight latency probe shown to a candidate before starting a timed test (User only)', responses: { 200: { description: 'Round-trip timing info' } } },
        },
        '/test-attempts/preview/{inviteCode}': {
            get: {
                tags: ['Proctored Tests'], summary: 'Preview a test\'s instructions/rules by its invite code before starting (User only)',
                parameters: [{ name: 'inviteCode', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Test preview (no questions/answers)' }, 404: { description: 'Invalid invite code' } },
            },
        },
        '/test-attempts/{attemptId}': {
            get: {
                tags: ['Proctored Tests'], summary: 'Full attempt detail including answers and score (Approved recruiter only)',
                parameters: [{ name: 'attemptId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Attempt document' }, 404: { description: 'Not found' } },
            },
        },
        '/test-attempts/start/{inviteCode}': {
            post: {
                tags: ['Proctored Tests'], summary: 'Start a timed test attempt by invite code (User only)',
                parameters: [{ name: 'inviteCode', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 201: { description: 'Attempt started, questions returned (no answer key)' }, 404: { description: 'Invalid invite code' } },
            },
        },
        '/test-attempts/{attemptId}/answers': {
            put: {
                tags: ['Proctored Tests'], summary: 'Autosave answers for an in-progress attempt, does not end it (User only)',
                parameters: [{ name: 'attemptId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { answers: { type: 'array', items: { type: 'object', properties: { questionId: { type: 'string' }, answer: { type: 'string' } } } } }, required: ['answers'] } } } },
                responses: { 200: { description: 'Saved' }, 400: { description: 'Attempt already ended' }, 404: { description: 'Not found' } },
            },
            post: {
                tags: ['Proctored Tests'], summary: 'Submit answers for an in-progress attempt (User only)',
                parameters: [{ name: 'attemptId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { answers: { type: 'array', items: { type: 'object', properties: { questionId: { type: 'string' }, answer: { type: 'string' } } } } }, required: ['answers'] } } } },
                responses: { 200: { description: 'Submitted, scored' }, 404: { description: 'Not found' } },
            },
        },
        '/test-attempts/{attemptId}/violations': {
            post: {
                tags: ['Proctored Tests'], summary: 'Log a proctoring violation (tab switch, webcam snapshot) during an attempt (User only)',
                parameters: [{ name: 'attemptId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { snapshot: { type: 'string', format: 'binary' } } } } } },
                responses: { 200: { description: 'Logged' }, 404: { description: 'Not found' } },
            },
        },
        '/interviews/mine': {
            get: { tags: ['Interviews'], summary: 'List the logged-in candidate\'s scheduled interviews (User only)', responses: { 200: { description: 'Interview list' } } },
        },
        '/interviews/{scheduleId}/confirm': {
            post: {
                tags: ['Interviews'], summary: 'Candidate confirms one of the recruiter-proposed time slots (User only)',
                parameters: [{ name: 'scheduleId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { slotIndex: { type: 'integer' } }, required: ['slotIndex'] } } } },
                responses: { 200: { description: 'Confirmed' }, 404: { description: 'Not found' } },
            },
        },
        '/interviews/{scheduleId}/cancel': {
            patch: {
                tags: ['Interviews'], summary: 'Cancel an interview (either the candidate or the recruiter can call this)',
                parameters: [{ name: 'scheduleId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { reason: { type: 'string' } } } } } },
                responses: { 200: { description: 'Cancelled' }, 404: { description: 'Not found' } },
            },
        },
        '/job-applications/{applicationId}/schedule-interview': {
            post: {
                tags: ['Interviews'], summary: 'Propose 2-4 interview time slots for an applicant (Approved recruiter only)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { slots: { type: 'array', items: { type: 'object', properties: { start: { type: 'string' }, end: { type: 'string' } } } }, meetingLink: { type: 'string' }, notes: { type: 'string' } }, required: ['slots'] } } } },
                responses: { 201: { description: 'Interview scheduled, slots emailed to the candidate' }, 400: { description: 'Slots in the past, or invalid meeting link' }, 404: { description: 'Not found' } },
            },
        },
        '/job-applications/{applicationId}/interview': {
            get: {
                tags: ['Interviews'], summary: 'Get the interview schedule for one application (Approved recruiter only)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Interview detail' }, 404: { description: 'Not found' } },
            },
        },
        '/interviews/{scheduleId}/feedback': {
            post: {
                tags: ['Interviews'], summary: 'Submit post-interview feedback (Approved recruiter only)',
                parameters: [{ name: 'scheduleId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { recommendation: { type: 'string', enum: ['strong_yes', 'yes', 'no', 'strong_no'] }, rating: { type: 'integer' }, strengths: { type: 'string' }, concerns: { type: 'string' } }, required: ['recommendation', 'rating'] } } } },
                responses: { 200: { description: 'Feedback saved' }, 404: { description: 'Not found' } },
            },
        },
        '/recruiter-ai/job-description': {
            post: {
                tags: ['Recruiter AI'], summary: 'AI-draft a job description from a title + must-haves (Approved recruiter only, plan-metered)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { title: { type: 'string' }, employmentType: { type: 'string' }, mustHaves: { type: 'string' } }, required: ['title', 'mustHaves'] } } } },
                responses: { 200: { description: 'Generated description' }, 403: { description: 'Monthly quota reached' } },
            },
        },
        '/recruiter-ai/interview-questions': {
            post: {
                tags: ['Recruiter AI'], summary: 'AI-generate interview questions for a job (Approved recruiter only, plan-metered)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { jobId: { type: 'string' }, questionCount: { type: 'integer' } }, required: ['jobId'] } } } },
                responses: { 200: { description: 'Generated questions' }, 403: { description: 'Monthly quota reached' }, 404: { description: 'Job not found' } },
            },
        },
        '/recruiter-ai/applications/{applicationId}/summary': {
            get: {
                tags: ['Recruiter AI'], summary: 'AI-generate a candidate summary for one application (Approved recruiter only, plan-metered)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Generated summary' }, 403: { description: 'Monthly quota reached' }, 404: { description: 'Not found' } },
            },
        },
        '/job-applications/{applicationId}/messages': {
            get: {
                tags: ['Messaging'], summary: 'Get the message thread for one application (either the candidate or the recruiter)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Message history' }, 404: { description: 'Not found' } },
            },
            post: {
                tags: ['Messaging'], summary: 'Send a message in an application\'s thread (either the candidate or the recruiter)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } } } },
                responses: { 201: { description: 'Message sent' }, 404: { description: 'Not found' } },
            },
        },
        '/notifications': {
            get: { tags: ['Notifications'], summary: 'List the logged-in user\'s notifications', responses: { 200: { description: 'Notification list' } } },
        },
        '/notifications/unread-count': {
            get: { tags: ['Notifications'], summary: 'Unread notification count, for the bell badge', responses: { 200: { description: 'Count' } } },
        },
        '/notifications/read-all': {
            patch: { tags: ['Notifications'], summary: 'Mark every notification as read', responses: { 200: { description: 'Marked' } } },
        },
        '/notifications/{notificationId}/read': {
            patch: {
                tags: ['Notifications'], summary: 'Mark one notification as read',
                parameters: [{ name: 'notificationId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Marked' }, 404: { description: 'Not found' } },
            },
        },
        '/notifications/push/public-key': {
            get: { tags: ['Notifications'], summary: 'Get the Web Push VAPID public key (public)', security: [], responses: { 200: { description: 'Public key' } } },
        },
        '/notifications/push/subscribe': {
            post: {
                tags: ['Notifications'], summary: 'Subscribe the logged-in user\'s browser to Web Push',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { endpoint: { type: 'string' }, keys: { type: 'object', properties: { p256dh: { type: 'string' }, auth: { type: 'string' } } }, userAgent: { type: 'string' } }, required: ['endpoint', 'keys'] } } } },
                responses: { 200: { description: 'Subscribed' }, 400: { description: 'Invalid subscription' } },
            },
        },
        '/notifications/push/unsubscribe': {
            post: {
                tags: ['Notifications'], summary: 'Unsubscribe the logged-in user\'s browser from Web Push',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { endpoint: { type: 'string' } }, required: ['endpoint'] } } } },
                responses: { 200: { description: 'Unsubscribed' } },
            },
        },
        '/testimonials': {
            post: {
                tags: ['Testimonials'], summary: 'Submit a success-story testimonial (User or Recruiter)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { role: { type: 'string' }, quote: { type: 'string' }, rating: { type: 'integer' } }, required: ['role', 'quote', 'rating'] } } } },
                responses: { 201: { description: 'Submitted, pending moderation' }, 400: { description: 'Invalid body' } },
            },
        },
        '/testimonials/mine': {
            get: { tags: ['Testimonials'], summary: 'Get the logged-in user\'s own submitted testimonial, if any (User or Recruiter)', responses: { 200: { description: 'Testimonial, or null' } } },
        },
        '/testimonials/approved': {
            get: { tags: ['Testimonials'], summary: 'Public approved testimonials for the homepage (public)', security: [], responses: { 200: { description: 'Approved testimonial list' } } },
        },
        '/admin/testimonials': {
            get: { tags: ['Testimonials'], summary: 'List every testimonial for moderation (Support+)', responses: { 200: { description: 'Testimonial list' } } },
        },
        '/admin/testimonials/{testimonialId}': {
            patch: {
                tags: ['Testimonials'], summary: 'Approve or reject a testimonial (Admin only)',
                parameters: [{ name: 'testimonialId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string', enum: ['approved', 'rejected'] } }, required: ['status'] } } } },
                responses: { 200: { description: 'Updated' }, 404: { description: 'Not found' } },
            },
            delete: {
                tags: ['Testimonials'], summary: 'Delete a testimonial (Admin only)',
                parameters: [{ name: 'testimonialId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Deleted' }, 404: { description: 'Not found' } },
            },
        },
        '/reports': {
            post: {
                tags: ['Reports'], summary: 'Submit a bug report or feature request (any logged-in role)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { type: { type: 'string', enum: ['bug', 'feature'] }, title: { type: 'string' }, description: { type: 'string' } }, required: ['type', 'title', 'description'] } } } },
                responses: { 201: { description: 'Submitted' }, 400: { description: 'Invalid body' } },
            },
        },
        '/reports/mine': {
            get: { tags: ['Reports'], summary: 'List the logged-in user\'s own submitted reports', responses: { 200: { description: 'Report list' } } },
        },
        '/admin/reports': {
            get: { tags: ['Reports'], summary: 'List every report for triage (Support+)', responses: { 200: { description: 'Report list' } } },
        },
        '/admin/reports/{reportId}': {
            patch: {
                tags: ['Reports'], summary: 'Update a report\'s status (Support+)',
                parameters: [{ name: 'reportId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string', enum: ['open', 'in_progress', 'planned', 'resolved', 'declined'] }, adminNote: { type: 'string' } }, required: ['status'] } } } },
                responses: { 200: { description: 'Updated' }, 404: { description: 'Not found' } },
            },
            delete: {
                tags: ['Reports'], summary: 'Delete a report (Admin only)',
                parameters: [{ name: 'reportId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Deleted' }, 404: { description: 'Not found' } },
            },
        },
        '/feedback/status': {
            get: { tags: ['Feedback'], summary: 'Whether the in-app feedback popup should show for this user right now (User only)', responses: { 200: { description: 'shouldShow + nagging-cadence info' } } },
        },
        '/feedback': {
            post: {
                tags: ['Feedback'], summary: 'Submit in-app star-rating/NPS feedback (User only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { rating: { type: 'integer' }, referralScore: { type: 'integer' }, reviewText: { type: 'string' } }, required: ['rating', 'referralScore'] } } } },
                responses: { 201: { description: 'Submitted' }, 400: { description: 'Invalid body' } },
            },
        },
        '/admin/canned-responses': {
            get: { tags: ['Canned Responses'], summary: 'List canned reply templates (Support+)', responses: { 200: { description: 'Template list' } } },
            post: {
                tags: ['Canned Responses'], summary: 'Create a canned reply template (Admin only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' } }, required: ['title', 'body'] } } } },
                responses: { 201: { description: 'Created' }, 400: { description: 'Invalid body' } },
            },
        },
        '/admin/canned-responses/{responseId}': {
            patch: {
                tags: ['Canned Responses'], summary: 'Update a canned reply template (Admin only)',
                parameters: [{ name: 'responseId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Updated' }, 404: { description: 'Not found' } },
            },
            delete: {
                tags: ['Canned Responses'], summary: 'Delete a canned reply template (Admin only)',
                parameters: [{ name: 'responseId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Deleted' }, 404: { description: 'Not found' } },
            },
        },
        '/career/overview': {
            get: { tags: ['Career'], summary: 'Career Copilot dashboard overview (matches, roadmap progress, follow-ups) (User only)', responses: { 200: { description: 'Overview data' } } },
        },
        '/career/application-copilot': {
            post: {
                tags: ['Career'], summary: 'AI guidance for one specific application, from a board job or pasted job text (User only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { jobId: { type: 'string' }, resumeId: { type: 'string' }, jobText: { type: 'string' } } } } } },
                responses: { 200: { description: 'Copilot guidance' }, 400: { description: 'Neither jobId nor jobText given' } },
            },
        },
        '/career/match': {
            post: {
                tags: ['Career'], summary: 'Smart-match the user\'s resume against a job or pasted job text (User only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { jobId: { type: 'string' }, resumeId: { type: 'string' }, jobText: { type: 'string' } } } } } },
                responses: { 200: { description: 'Match score + gaps' } },
            },
        },
        '/career/roadmap': {
            post: {
                tags: ['Career'], summary: 'Generate a career roadmap toward a target role/job (User only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { targetRole: { type: 'string' }, jobText: { type: 'string' }, targetJob: { type: 'string' } } } } } },
                responses: { 201: { description: 'Roadmap generated' } },
            },
        },
        '/career/follow-ups': {
            get: { tags: ['Career'], summary: 'List the logged-in user\'s follow-up reminders (User only)', responses: { 200: { description: 'Follow-up list' } } },
            post: {
                tags: ['Career'], summary: 'Create a follow-up reminder (User only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { title: { type: 'string' }, dueAt: { type: 'string' }, kind: { type: 'string', enum: ['follow-up', 'interview', 'deadline', 'custom'] }, application: { type: 'string' } }, required: ['title', 'dueAt'] } } } },
                responses: { 201: { description: 'Created' } },
            },
        },
        '/career/follow-ups/{followUpId}': {
            patch: {
                tags: ['Career'], summary: 'Toggle a follow-up reminder complete/incomplete (User only)',
                parameters: [{ name: 'followUpId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { completed: { type: 'boolean' } }, required: ['completed'] } } } },
                responses: { 200: { description: 'Updated' }, 404: { description: 'Not found' } },
            },
        },
        '/career/profile': {
            get: { tags: ['Career'], summary: 'The logged-in user\'s Career Copilot profile (User only)', responses: { 200: { description: 'Profile data' } } },
        },
        '/career/profile/share': {
            post: { tags: ['Career'], summary: 'Generate/rotate a public share link for the Career Copilot profile (User only)', responses: { 200: { description: 'shareId returned' } } },
        },
        '/public/career/{shareId}': {
            get: {
                tags: ['Career'], summary: 'Public shared Career Copilot profile (no auth, safe subset only)', security: [],
                parameters: [{ name: 'shareId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Public profile' }, 404: { description: 'Not found' } },
            },
        },
        '/public/jobs/{jobId}/trust': {
            get: {
                tags: ['Career'], summary: 'Public trust signals for a job (recruiter responsiveness etc.)', security: [],
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Trust signal data' }, 404: { description: 'Not found' } },
            },
        },
        '/career/interview-feedback': {
            post: {
                tags: ['Career'], summary: 'Get AI feedback on a practice interview question/answer pair (User only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { question: { type: 'string' }, answer: { type: 'string' } }, required: ['question', 'answer'] } } } },
                responses: { 200: { description: 'AI feedback' } },
            },
        },
        '/jobs/{jobId}/candidate-matches': {
            get: {
                tags: ['Career'], summary: 'Recruiter-side candidate matches for a job, ranked by Career Copilot fit (Approved recruiter only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Ranked candidate list' }, 404: { description: 'Not found' } },
            },
        },
        '/search': {
            get: { tags: ['Search'], summary: 'Global command-palette search, scoped by caller role', parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'Results grouped by category' }, 400: { description: 'Query too long' } } },
        },
        '/track-visit': {
            post: { tags: ['Visitor'], summary: 'Record an anonymous first-visit beacon (public)', security: [], responses: { 200: { description: 'Recorded' } } },
        },
        '/applications/analytics': {
            get: { tags: ['Application Tracker'], summary: 'Aggregate stats across the logged-in user\'s tracked applications (User only)', responses: { 200: { description: 'Analytics data' } } },
        },
        '/applications/rejection-patterns': {
            get: { tags: ['Application Tracker'], summary: 'Patterns detected across the user\'s rejected applications (User only)', responses: { 200: { description: 'Pattern summary' } } },
        },
        '/applications': {
            post: {
                tags: ['Application Tracker'], summary: 'Add a tracked application to the Kanban board (User only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { company: { type: 'string' }, role: { type: 'string' }, status: { type: 'string', enum: ['Applied', 'Interview', 'Offer', 'Rejected'] }, location: { type: 'string' }, jobUrl: { type: 'string' }, notes: { type: 'string' }, appliedDate: { type: 'string' } }, required: ['company', 'role'] } } } },
                responses: { 201: { description: 'Created' }, 400: { description: 'Missing company/role' } },
            },
            get: {
                tags: ['Application Tracker'], summary: 'List the logged-in user\'s tracked applications (User only)',
                responses: { 200: { description: 'Application list' } },
            },
        },
        '/applications/{applicationId}': {
            patch: {
                tags: ['Application Tracker'], summary: 'Update a tracked application, e.g. drag between Kanban columns (User only)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Updated' }, 404: { description: 'Not found' } },
            },
            delete: {
                tags: ['Application Tracker'], summary: 'Delete a tracked application (User only)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Deleted' }, 404: { description: 'Not found' } },
            },
        },
        '/applications/{applicationId}/diagnose': {
            post: {
                tags: ['Application Tracker'], summary: 'AI-diagnose why a rejected application was likely rejected (User only, consumes a credit)',
                parameters: [{ name: 'applicationId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Diagnosis' }, 403: { description: 'Out of credits' }, 404: { description: 'Not found' } },
            },
        },
        '/admin/stats': { get: { tags: ['Admin'], summary: 'Dashboard stats (Support+)', responses: { 200: { description: 'OK' }, 403: { description: 'Forbidden' } } } },
        '/admin/users': { get: { tags: ['Admin'], summary: 'Paginated/searchable user list (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/users/{userId}/reviews': { get: { tags: ['Admin'], summary: 'A user\'s reviews (Support+)', parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
        '/admin/users/{userId}/chats': { get: { tags: ['Admin'], summary: 'A user\'s chats (Support+)', parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
        '/admin/chats/{chatId}': { get: { tags: ['Admin'], summary: 'Any chat detail (Support+)', parameters: [{ name: 'chatId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
        '/admin/users/{userId}/credits': { patch: { tags: ['Admin'], summary: 'Adjust a user\'s used-credit count (Support+)', parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
        '/admin/payments': { get: { tags: ['Admin'], summary: 'Payments dashboard (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/payments/{paymentId}/refund': {
            post: {
                tags: ['Admin'], summary: 'Refund a payment, in full or partially (Admin only)',
                parameters: [{ name: 'paymentId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { amount: { type: 'integer', description: 'Paise, omit for a full refund' }, reason: { type: 'string' } } } } } },
                responses: { 200: { description: 'Refunded' }, 404: { description: 'Not found' } },
            },
        },
        '/admin/ai': { get: { tags: ['Admin'], summary: 'AI cost/health stats (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/ai/by-user': { get: { tags: ['Admin'], summary: 'AI usage broken down per user, grouped by plan (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/at-risk': { get: { tags: ['Admin'], summary: 'Quiet ProMax/Pro subscribers worth a check-in (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/referral-abuse': { get: { tags: ['Admin'], summary: 'Referral-abuse signals — self-referrals, rapid signup+login loops, payout velocity (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/health': { get: { tags: ['Admin'], summary: 'System health check (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/insights': { get: { tags: ['Admin'], summary: 'Product insights (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/traffic': { get: { tags: ['Admin'], summary: 'Unique visitors + logins over day/week/month, for the Overview traffic chart (Support+)', parameters: [{ name: 'range', in: 'query', schema: { type: 'string', enum: ['day', 'week', 'month'] } }], responses: { 200: { description: 'OK' } } } },
        '/admin/deletions': { get: { tags: ['Admin'], summary: 'Account-purge history from the cleanup cron (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/reconciliation': { get: { tags: ['Admin'], summary: 'Payment reconciliation — refunds that happened vs. should have (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/security': { get: { tags: ['Admin'], summary: 'Security signals — account lockouts and related audit entries (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/search': { get: { tags: ['Admin'], summary: 'Admin global user search bar, shows ban status (Support+)', parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
        '/admin/announcements': {
            get: { tags: ['Admin'], summary: 'List all announcements (Support+)', responses: { 200: { description: 'OK' } } },
            post: { tags: ['Admin'], summary: 'Create an announcement (Admin only)', responses: { 200: { description: 'OK' }, 403: { description: 'Forbidden' } } },
        },
        '/admin/users/bulk-role': {
            patch: {
                tags: ['Admin'], summary: 'Promote several Users to Support in one call (Admin only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { userIds: { type: 'array', items: { type: 'string' } }, role: { type: 'string', enum: ['Support'] } }, required: ['userIds', 'role'] } } } },
                responses: { 200: { description: 'OK' } },
            },
        },
        '/admin/users/{userId}/role': { patch: { tags: ['Admin'], summary: 'Promote a User to Support (Admin only, Support is the only allowed transition)', parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { role: { type: 'string', enum: ['Support'] } }, required: ['role'] } } } }, responses: { 200: { description: 'OK' } } } },
        '/admin/users/{userId}/note': {
            patch: {
                tags: ['Admin'], summary: 'Set the internal admin sticky-note on a user, never shown to them (Support+)',
                parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { note: { type: 'string' } } } } } },
                responses: { 200: { description: 'OK' }, 404: { description: 'Not found' } },
            },
        },
        '/admin/users/{userId}/resend-reset': {
            post: {
                tags: ['Admin'], summary: 'Resend a password-reset email to a locked-out user (Support+)',
                parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Email sent' }, 404: { description: 'Not found' } },
            },
        },
        '/admin/recruiter-applications': { get: { tags: ['Admin'], summary: 'Recruiter self-signup approval queue, pending first (Admin only)', responses: { 200: { description: 'OK' } } } },
        '/admin/recruiter-applications/export': {
            get: {
                tags: ['Admin'],
                summary: 'Export recruiter applications (Admin only)',
                description: 'Returns all application statuses. Supply both dates to filter inclusively; the range may span at most 28 calendar days.',
                parameters: [
                    { name: 'startDate', in: 'query', required: false, schema: { type: 'string', format: 'date' } },
                    { name: 'endDate', in: 'query', required: false, schema: { type: 'string', format: 'date' } },
                ],
                responses: {
                    200: { description: 'Applications ready for CSV export' },
                    400: { description: 'Invalid or overlong date range' },
                },
            },
        },
        '/admin/recruiter-data-health': { get: { tags: ['Admin'], summary: 'Data-quality checks across recruiter accounts/jobs (Admin only)', responses: { 200: { description: 'OK' } } } },
        '/admin/jobs/{jobId}/force-expire': {
            post: {
                tags: ['Admin'], summary: 'Force-close a job regardless of its expiry date (Admin only)',
                parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Closed' }, 404: { description: 'Not found' } },
            },
        },
        '/admin/recruiter-applications/{userId}/approve': {
            post: {
                tags: ['Admin'], summary: 'Approve a pending recruiter application (Admin only)',
                parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'Approved' }, 404: { description: 'Not found' } },
            },
        },
        '/admin/recruiter-applications/{userId}/reject': {
            post: {
                tags: ['Admin'], summary: 'Reject a pending recruiter application (Admin only)',
                parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { reason: { type: 'string' } } } } } },
                responses: { 200: { description: 'Rejected' }, 404: { description: 'Not found' } },
            },
        },
        '/admin/users/{userId}/plan': { patch: { tags: ['Admin'], summary: 'Manually set a user\'s plan (Admin only)', parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { plan: { type: 'string' }, billingCycle: { type: 'string', enum: ['monthly', 'yearly'] } }, required: ['plan'] } } } }, responses: { 200: { description: 'OK' } } } },
        '/admin/users/bulk-ban': {
            patch: {
                tags: ['Admin'], summary: 'Ban or unban several users in one call (Admin only, self/Admin targets skipped not failed)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { userIds: { type: 'array', items: { type: 'string' } }, banned: { type: 'boolean' }, reason: { type: 'string' } }, required: ['userIds', 'banned'] } } } },
                responses: { 200: { description: 'OK' } },
            },
        },
        '/admin/users/bulk-resend-nudge': {
            post: {
                tags: ['Admin'], summary: 'Resend the win-back email to several inactive users in one call (Admin only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { userIds: { type: 'array', items: { type: 'string' } } }, required: ['userIds'] } } } },
                responses: { 200: { description: 'OK' } },
            },
        },
        '/admin/users/bulk-delete': {
            post: {
                tags: ['Admin'], summary: 'Delete several accounts and everything they own in one call (Admin only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { userIds: { type: 'array', items: { type: 'string' } } }, required: ['userIds'] } } } },
                responses: { 200: { description: 'OK' } },
            },
        },
        '/admin/users/{userId}/ban': { patch: { tags: ['Admin'], summary: 'Ban or unban a user (Admin only)', parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { banned: { type: 'boolean' }, reason: { type: 'string' } }, required: ['banned'] } } } }, responses: { 200: { description: 'OK' } } } },
        '/admin/users/{userId}/reject-appeal': {
            patch: {
                tags: ['Admin'], summary: 'Reject a suspended account\'s appeal, closing it out as final (Admin only)',
                parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { 200: { description: 'OK' }, 404: { description: 'Not found' } },
            },
        },
        '/admin/users/{userId}/permanent-suspend': {
            patch: {
                tags: ['Admin'], summary: 'Permanently suspend a Support account, no-appeal (Admin only)',
                parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { reason: { type: 'string' } }, required: ['reason'] } } } },
                responses: { 200: { description: 'OK' }, 404: { description: 'Not found' } },
            },
        },
        '/admin/users/{userId}/impersonate': { post: { tags: ['Admin'], summary: 'Get a 15-minute impersonation token (Admin only)', parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
        '/admin/users/grant-credits-all': {
            post: {
                tags: ['Admin'], summary: 'Broadcast bonus AI credits to every User account (Admin only)',
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { credits: { type: 'integer' }, reason: { type: 'string' } }, required: ['credits'] } } } },
                responses: { 200: { description: 'OK' } },
            },
        },
        '/admin/users/{userId}': {
            get: { tags: ['Admin'], summary: 'User detail (Support+)', parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
            delete: { tags: ['Admin'], summary: 'Delete a user and cascade their chats/reviews (Admin only)', parameters: [{ name: 'userId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
        },
        '/admin/audit': { get: { tags: ['Admin'], summary: 'Audit log (Admin only)', responses: { 200: { description: 'OK' } } } },
        '/admin/my-activity': { get: { tags: ['Admin'], summary: 'The caller\'s own admin actions today, hard-scoped (Support+)', responses: { 200: { description: 'OK' } } } },
        '/admin/credit-grants': { get: { tags: ['Admin'], summary: 'History of bonus-credit grants, admin and referral, searchable (Admin only)', responses: { 200: { description: 'OK' } } } },
        '/admin/settings': { get: { tags: ['Admin'], summary: 'List feature-flag settings (Admin only)', responses: { 200: { description: 'OK' } } } },
        '/admin/settings/{key}': {
            patch: {
                tags: ['Admin'], summary: 'Enable/disable a feature flag (Admin only)',
                parameters: [{ name: 'key', in: 'path', required: true, schema: { type: 'string' } }],
                requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { enabled: { type: 'boolean' }, note: { type: 'string' }, disabledUntil: { type: 'string', nullable: true } }, required: ['enabled'] } } } },
                responses: { 200: { description: 'OK' }, 400: { description: 'Unknown key, or missing reason/re-enable time when disabling' } },
            },
        },
        '/admin/announcements/{announcementId}': {
            patch: { tags: ['Admin'], summary: 'Toggle an announcement live/off (Admin only)', parameters: [{ name: 'announcementId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
            delete: { tags: ['Admin'], summary: 'Delete an announcement (Admin only)', parameters: [{ name: 'announcementId', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } },
        },
        '/announcements/active': {
            get: { tags: ['Announcements'], summary: 'Get the current live announcement banner (public)', security: [], responses: { 200: { description: 'Active announcement or null' } } },
        },
    },
}

module.exports = swaggerDocument
