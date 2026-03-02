import { Router, Request, Response } from 'express';
import { config } from '../config';

/**
 * Apple App Site Association (AASA)
 *
 * This file must be served at /.well-known/apple-app-site-association
 * (and optionally at /apple-app-site-association for older iOS versions).
 *
 * Apple's servers will fetch this to validate your Associated Domains
 * entitlement. The "webcredentials" key enables passkeys/Sign in with Apple.
 *
 * Your iOS app must have the Associated Domains entitlement:
 *   webcredentials:<RP_ID>
 *
 * Apple docs: https://developer.apple.com/documentation/xcode/supporting-associated-domains
 */

const router = Router();

function buildAASA() {
  return {
    webcredentials: {
      apps: [`${config.APPLE_TEAM_ID}.${config.APPLE_BUNDLE_ID}`],
    },
    // Uncomment if you also use Universal Links (deep links):
    // applinks: {
    //   apps: [],
    //   details: [
    //     {
    //       appID: `${config.APPLE_TEAM_ID}.${config.APPLE_BUNDLE_ID}`,
    //       paths: ['*'],
    //     },
    //   ],
    // },
  };
}

router.get(
  ['/.well-known/apple-app-site-association', '/apple-app-site-association'],
  (_req: Request, res: Response) => {
    // Apple requires this exact content-type; do NOT use application/json
    res.setHeader('Content-Type', 'application/json');
    res.json(buildAASA());
  }
);

export default router;
