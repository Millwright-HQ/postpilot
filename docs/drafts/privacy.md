# PostPilot Privacy Policy (DRAFT)

Last updated: [DATE OF PUBLISHING]

PostPilot is a web app that lets you schedule videos and publish them to your own social media accounts.
It is run by [DECIDE: operator name, e.g. a person or registered company, and country] ("we", "us").
This policy explains what we collect, why, and what you can do about it. Contact: hqmillwright@gmail.com.

## What we collect

- **Your account:** your name, email address and a scrambled (hashed) copy of your password. We never store your password itself.
- **Your businesses:** the business names and time zones you enter.
- **Connected social accounts:** when you connect TikTok (or another platform), we receive and store the account's ID,
  display name and the access and refresh tokens the platform gives us, so we can publish on your behalf.
  From TikTok we read your basic profile (open ID, display name, avatar) and, each time you open the posting screen,
  your creator settings (nickname, allowed privacy levels, comment/Duet/Stitch settings, maximum video length).
- **Content you schedule:** captions, the videos and images you upload, the publish time, and the posting options you pick
  (privacy level, interaction settings, branded content disclosure).
- **Publishing results:** whether each post was published or failed, the platform's post ID, and error details when it failed.
- **API tokens:** if you create a token to connect Claude or another tool, we store only a hash of it.
- **Cookies:** one sign-in cookie and one that remembers which business you're working in. No advertising or tracking cookies.
- **Server logs:** our hosting providers keep short-lived technical logs (such as request times and errors).

## How we use it

Only to run PostPilot for you: to sign you in, show your calendar, publish your scheduled posts to the accounts you
connected, tell you whether they went out, and email you about your account (sign-up confirmation and password resets).
We do not sell your data, use it for advertising, or share it with anyone except the providers below.

## Who processes it

- **Amazon Web Services** stores your data and media and runs the publishing (DynamoDB, S3, Lambda, EventBridge).
- **Vercel** hosts the website and app.
- **Resend** sends our account emails.
- **TikTok** (and YouTube or Instagram, if you connect them) receives the content you choose to publish, under that platform's own privacy policy.

## Media files

Uploaded media is stored in our storage bucket at a long, random web address, because TikTok and other platforms fetch the
file from that address to publish it. Anyone who has the exact address could open the file, but the address is never
listed or linked publicly. Media is deleted when you delete the post, and automatically after at most one year.

## How long we keep it

We keep your data while your account exists. When you disconnect a social account, we delete its stored tokens.
When you delete a post, we delete it and its media. When you delete your account, we delete your login, every business you
own alone, and their connected accounts, posts and media straight away. Technical logs are kept for up to 14 days.

## Your choices and rights

- Disconnect any social account in the app, or revoke PostPilot's access from that platform's own settings
  (in TikTok: Settings and privacy, Security and permissions, Apps and services permissions).
- Delete your account yourself from Business settings in the app, or email us and we'll do it.
- Email us to ask for a copy of your data or to correct it.

## Children

PostPilot is not for anyone under [DECIDE: minimum age, e.g. 18].

## Changes

If we change this policy, we'll update the date above and, for important changes, email you first.
