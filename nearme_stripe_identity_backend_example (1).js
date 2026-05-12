/**
 * NearMe Stripe Identity age verification backend example
 * ------------------------------------------------------
 * Install:
 *   npm init -y
 *   npm install express stripe dotenv cors
 *
 * .env:
 *   STRIPE_SECRET_KEY=sk_test_xxx
 *   STRIPE_WEBHOOK_SECRET=whsec_xxx
 *   APP_URL=http://localhost:3000
 *   PORT=3000
 *
 * IMPORTANT:
 * - Never expose STRIPE_SECRET_KEY in frontend HTML.
 * - Replace the TODO database functions with Supabase updates.
 * - Store only age verification status/result, not ID photos or selfies.
 */

import 'dotenv/config';
import express from 'express';
import Stripe from 'stripe';
import cors from 'cors';

const app = express();
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const APP_URL = process.env.APP_URL || 'http://localhost:3000';

app.use(cors({ origin: APP_URL }));

// Normal JSON body for app endpoints.
app.use((req, res, next) => {
  if (req.originalUrl === '/api/identity/webhook') return next();
  express.json()(req, res, next);
});

function calculateAge(dob) {
  if (!dob || !dob.year || !dob.month || !dob.day) return null;
  const today = new Date();
  let age = today.getFullYear() - dob.year;
  const monthDiff = today.getMonth() + 1 - dob.month;
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.day)) age -= 1;
  return age;
}

async function markVerificationPending({ userId, sessionId, residenceCountry, documentCountry, documentType }) {
  // TODO Supabase example:
  // await supabase.from('profiles').update({
  //   verification_status: 'pending',
  //   stripe_verification_session_id: sessionId,
  //   country_of_residence: residenceCountry,
  //   document_country: documentCountry,
  //   document_type: documentType
  // }).eq('id', userId);
  console.log('PENDING', { userId, sessionId, residenceCountry, documentCountry, documentType });
}

async function markVerificationResult({ userId, sessionId, approved, status, ageOver18, verifiedAt }) {
  // TODO Supabase example:
  // await supabase.from('profiles').update({
  //   verification_status: status,
  //   age_verified: approved,
  //   age_over_18: ageOver18,
  //   age_verified_at: verifiedAt
  // }).eq('id', userId);
  console.log('RESULT', { userId, sessionId, approved, status, ageOver18, verifiedAt });
}

app.post('/api/identity/start-verification', async (req, res) => {
  try {
    // In production, get this from the logged-in session/JWT, not from the browser body.
    const userId = req.body.user_id || 'demo_user_replace_with_auth_user_id';
    const residenceCountry = String(req.body.residence_country || '').toUpperCase();
    const documentCountry = String(req.body.document_country || '').toUpperCase();
    const documentType = req.body.document_type || 'driving_license';

    if (!/^[A-Z]{2}$/.test(residenceCountry) || !/^[A-Z]{2}$/.test(documentCountry)) {
      return res.status(400).json({ error: 'Invalid country code.' });
    }

    const allowedTypes = ['driving_license', 'id_card', 'passport'];
    const allowedDocumentType = allowedTypes.includes(documentType) ? documentType : 'driving_license';

    const session = await stripe.identity.verificationSessions.create({
      type: 'document',
      metadata: {
        user_id: userId,
        residence_country: residenceCountry,
        document_country: documentCountry,
        requested_document_type: allowedDocumentType,
        purpose: 'nearme_18_plus_age_gate'
      },
      options: {
        document: {
          allowed_types: [allowedDocumentType],
          require_matching_selfie: true
        }
      },
      return_url: `${APP_URL}/?identity_status=returned`
    });

    await markVerificationPending({
      userId,
      sessionId: session.id,
      residenceCountry,
      documentCountry,
      documentType: allowedDocumentType
    });

    // Frontend can either redirect to session.url or use client_secret with Stripe.js verifyIdentity().
    res.json({ id: session.id, url: session.url, client_secret: session.client_secret });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not start Stripe Identity verification.' });
  }
});

// Stripe webhook endpoint. Configure this URL in Stripe Dashboard.
app.post('/api/identity/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      req.headers['stripe-signature'],
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.sendStatus(400);
  }

  const session = event.data.object;
  const userId = session.metadata?.user_id;

  try {
    if (event.type === 'identity.verification_session.verified') {
      // Retrieve the verified DOB. Access to sensitive outputs must be controlled in Stripe.
      const fullSession = await stripe.identity.verificationSessions.retrieve(session.id, {
        expand: ['verified_outputs.dob']
      });

      const dob = fullSession.verified_outputs?.dob;
      const age = calculateAge(dob);
      const ageOver18 = age !== null && age >= 18;

      await markVerificationResult({
        userId,
        sessionId: session.id,
        approved: ageOver18,
        status: ageOver18 ? 'approved' : 'underage_blocked',
        ageOver18,
        verifiedAt: new Date().toISOString()
      });
    }

    if (event.type === 'identity.verification_session.requires_input') {
      await markVerificationResult({
        userId,
        sessionId: session.id,
        approved: false,
        status: 'requires_input',
        ageOver18: false,
        verifiedAt: null
      });
    }

    if (event.type === 'identity.verification_session.canceled') {
      await markVerificationResult({
        userId,
        sessionId: session.id,
        approved: false,
        status: 'canceled',
        ageOver18: false,
        verifiedAt: null
      });
    }

    res.json({ received: true });
  } catch (error) {
    console.error(error);
    res.sendStatus(500);
  }
});

app.listen(process.env.PORT || 3000, () => {
  console.log(`NearMe Identity API running on ${APP_URL}`);
});
