# Google Play release: Luster Ent 1.0.1 (versionCode 101)

Generated 2027-01-01T06:05:02.341Z by play/scripts/build-release.mjs. Website: https://www.lusterent.com

## Status
**4 item(s) block submission**

- [ ] Digital Asset Links: https://www.lusterent.com/.well-known/assetlinks.json is missing or does not name com.lusterent.app. Without it the app shows a browser address bar. This pipeline writes the file for you once the Play signing fingerprint is known.
- [ ] The .aab is unsigned: add the upload key to the repo's GitHub secrets (see play/README.md)
- [ ] GitHub secret PLAY_UPLOAD_KEYSTORE_BASE64 is not set
- [ ] GitHub secret PLAY_UPLOAD_KEYSTORE_PASSWORD is not set

Worth fixing:
- assetlinks.json needs the Play app signing SHA-256 from Play Console > Test and release > App integrity before it goes on the website

Done:
- [x] App title: 10/30 characters
- [x] Short description: 77/80 characters
- [x] Full description: 1278/4000 characters
- [x] Contact email: lusterent@gmail.com
- [x] Privacy policy is live: https://www.lusterent.com/privacy
- [x] Account deletion page is live: https://www.lusterent.com/delete-account
- [x] Hi-res icon 512x512, 32-bit PNG, 296 KB
- [x] Adaptive launcher icon layers (foreground and background) for mdpi to xxxhdpi
- [x] Splash screen logo, centered inside the Android 12 safe circle
- [x] 8 phone screenshots, 1080x1920, captioned device frames, no transparency
- [x] 8 tablet-7in screenshots, 1080x1920, captioned device frames, no transparency
- [x] 8 tablet-10in screenshots, 1440x2560, captioned device frames, no transparency
- [x] 8 chromebook screenshots, 1920x1080, captioned device frames, no transparency
- [x] Feature graphic 1024x500, 24-bit PNG with no transparency; logo, name and tagline inside the 924x400 safe zone
- [x] Target API level 36 (Android 16)
- [x] 16 KB memory page support: the bundle has no native libraries, so it is compatible
- [x] Website has the Google Play badge and phone banner, hidden until the app is published

## Build
- Package: `com.lusterent.app`
- Format: Android App Bundle (.aab), Trusted Web Activity of https://www.lusterent.com
- versionCode: 101 (goes up by 1 every pipeline run) / versionName: 1.0.1
- Target API: 36 / 16 KB page size: checked
- Signed: no

## Store listing
**App title** (10/30)
Luster Ent

**Short description** (77/80)
Explore the Luster Ent Inc. portfolio of apps, sites and brands in one place.

**Full description** (1278/4000)

Luster Ent is the official app of Luster Entertainment Inc. (Luster Ent Inc.), a holding company that builds and runs digital ventures across entertainment, technology, music, retail, travel and business tools.

SEE EVERY VENTURE IN ONE PLACE
The Portfolio tab shows each Luster Ent company with its logo, category and a short description. Tap a card to see more and open the site.

NEWS AND CAREERS
Company news and open roles appear in the News tab as soon as they are published.

PARTNER WITH LUSTER ENT
Have a business idea or a partnership in mind? Send a message to the Luster Ent team from the Partner tab and we will get back to you by email.

YOUR ACCOUNT
Partners can sign in to the Partner Portal. Your account works the same in the app and on lusterent.com, and you can delete it at any time from the More tab.

App features at a glance:
- The full Luster Ent portfolio with logos and descriptions
- Company news and careers
- Partnership inquiry form
- Partner sign-in, including Sign in with Google
- Privacy policy, terms and account deletion inside the app

Luster Ent Inc. is a holding company. Nothing in this app is investment, legal or financial advice or an offer of securities. Each portfolio site runs under its own terms.

Questions: lusterent@gmail.com.

## Every Play Console listing field
| Field | Value |
|---|---|
| App name | Luster Ent |
| Default language | English (United States) - en-US |
| App or game | App |
| Free or paid | Free |
| Category | Business |
| Tags (pick up to 5 in Store settings) | Business, Entertainment, News and magazines |
| Contact email | lusterent@gmail.com |
| Contact phone | optional, left blank |
| Website | https://www.lusterent.com |
| Privacy policy | https://www.lusterent.com/privacy |
| Promo video (YouTube) | optional, none yet |
| App icon | store-graphics/icon-512.png |
| Feature graphic | store-graphics/feature-graphic-1024x500.png |
| Phone screenshots | screenshots/phone (8) |
| 7-inch tablet screenshots | screenshots/tablet-7in (8) |
| 10-inch tablet screenshots | screenshots/tablet-10in (8) |
| Chromebook screenshots | screenshots/chromebook (8) |
| Ads | Yes, contains ads |
| Target audience | 18 and over |

Screenshot captions:
1. Luster Ent Inc. - Defined by vision. Powered by innovation. (/)
2. What we do - Digital ventures across many markets (/)
3. Every venture in one place - The full Luster Ent portfolio (/app/portfolio)
4. Tap any card to learn more - Logos, categories and descriptions (/app/portfolio)
5. Music, retail, travel and more - New ventures added as they launch (/app/portfolio)
6. Partner with Luster Ent - Send your idea straight to the team (/app/partner)
7. Everything else, one tap away - Account, policies and contact (/app-more)
8. Partner sign-in - Sign in with Google or email (/login)

## Policy URLs
- Privacy policy: https://www.lusterent.com/privacy
- Account deletion (web): https://www.lusterent.com/delete-account
- Account deletion (in app): the app shows the website, so the account page must offer Delete account

## Third-party SDK audit (for the Data Safety form)
| SDK | Used for | Data Safety answer | Packages |
|---|---|---|---|
| Neon Postgres | Database | Whatever the app stores about users | drizzle-orm, drizzle-zod, pg |
| Sign-in (Passport / OAuth) | Accounts | Personal info (name, email), User IDs | passport, passport-local |
| Email sending | Transactional email | Personal info (email address) | @types/nodemailer, nodemailer |
| AI provider | AI features | User content sent for processing | openai |
| Google AdSense | Ads | Device or other IDs, App activity; answer "Contains ads: Yes" | <script> |

Android permissions in the app: `android.permission.POST_NOTIFICATIONS`

## Declarations
- **Content rating questionnaire:** answer for what the website shows; the app shows the same pages.
- **Financial features declaration:** no financial SDKs found
- **Ads:** Yes, contains ads

## Play Console "App content" answers (copy each into Play Console)
| Declaration | Answer | Notes |
|---|---|---|
| Privacy policy | https://www.lusterent.com/privacy | Linked on the store listing and inside the app (website footer and the app's More tab) |
| Ads | Yes, my app contains ads | Google AdSense ads load on the website pages the app shows, so Play adds a "Contains ads" label |
| App access | All or some functionality is restricted | Add a test member login for reviewers in Play Console only (never in code): Browsing the portfolio, news and the partner form needs no account; the Partner Portal needs a partner login |
| Content rating | Category: All other app types | Violence No, sexual content No, bad language No, drugs/alcohol/tobacco No, gambling or simulated gambling No, users interact or share content No, shares location No, digital purchases in the app No, unrestricted web browsing No. Expected: Everyone or Teen (portfolio links to outside sites); no gambling in the app |
| Target audience and content | 18 and over | Not designed for children; answer No to "appeals to children" |
| News app | No |  |
| Data safety | See table below | Data is encrypted in transit (HTTPS). Users can ask for deletion: https://www.lusterent.com/delete-account |
| Government app | No |  |
| Financial features | My app doesn't provide any financial features (LENT Credit is website-only) | Payments, bank linking and crypto stay on the website only |
| Health apps | My app does not have any health features |  |
| Advertising ID | No, does not use advertising ID | Checked the built app's permissions |
| Account deletion | https://www.lusterent.com/delete-account | Web page plus Delete account inside the app |
| Permissions declaration | Not needed (no sensitive permissions) |  |

### Data safety form (draft)
- Does your app collect or share any of the required user data types? **Yes**
- Is all user data encrypted in transit? **Yes (HTTPS only)**
- Do you provide a way for users to request that their data is deleted? **Yes** (https://www.lusterent.com/delete-account)
- Shared with third parties: **Yes: Google AdSense ads on the pages receive device or other IDs and app activity for advertising**

| Data type | Item | Purpose | Collected how |
|---|---|---|---|
| Personal info | Name, Email address | Account management, App functionality, Developer communications | Required to make an account or send an inquiry |
| Photos and videos | Profile photo (only with Sign in with Google) | Account management | Optional |
| App activity | Other user-generated content (inquiry messages) | Developer communications | Optional |
| Messages | Other in-app messages (chat assistant questions) | App functionality | Optional |
| App info and performance | Diagnostics (hosting logs: IP address, browser, pages requested) | App functionality, Fraud prevention, security, and compliance | Collected automatically |
| Device or other IDs | Google AdSense | Ads | Collected automatically |

### Owner's steps in Play Console (only you can do these)
1. Create the app (name Luster Ent, App, Free) and fill App content with the answers above.
2. App access: add a test member account for Google's reviewers.
3. If your developer account is a personal account made after Nov 13, 2023: run a closed test with at least 12 testers opted in for 14 days in a row, then Apply for production on the Dashboard.
4. Upload the first .aab by hand (internal testing), turn on Play app signing, then send the app signing SHA-256 so the Digital Asset Links file can go live.
5. When the app is live on Google Play: set PLAY_PUBLISHED to true in the website code so the "Get it on Google Play" badge and the phone banner show.

## Web-only features (hidden in the app, kept on the website)
- **LENT Credit (/lent-credit, /lent-credit/dashboard)**: Credit lines, credit-builder memberships and bureau reporting fall under Play's Financial Services policy (licensing, declarations and extra review), so LENT Credit stays on the website.
- **PC Casino card in the portfolio**: Play does not allow apps to promote or link to real-money or crypto gambling without Play's gambling approval, so the app's portfolio leaves the PC Casino card out. The website still shows it.

The app opens `/?source=twa`, so the website can tell it is running inside the app and hide these.

## Release notes (1.0.1)
- Export Play store assets to a branch for the Play Console listing
- App mode: lift the chat bubble above the tab bar
- Google Play app: app layout, delete-account page, Play release pipeline
- SEO: prerender public pages with their own title, description and canonical
- Use Google's standard Sign in with Google button
- Make each portfolio card's title and logo open its site
- Show each site's web address under its title on the portfolio cards

## Files in this folder
- store-graphics/icon-512.png, store-graphics/feature-graphic-1024x500.png
- screenshots/phone, screenshots/tablet-7in, screenshots/tablet-10in
- launcher-icons/mipmap-*/ (adaptive foreground + background), splash/
- com.lusterent.app-1.0.1.aab
- assetlinks.json (goes on the website at /.well-known/assetlinks.json)
