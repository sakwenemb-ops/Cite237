# Cite237 — Product brief

**One line:** a trusted house and apartment listing platform for Cameroonians, launching in **Yaoundé** (then Douala and other cities).

## The problem
House-hunting in Cameroon is full of:
- fake or unlicensed agents charging a **visit fee for every viewing** (often around 10,000 FCFA), sometimes for houses already taken or that don't exist;
- **advance-payment scams**: several months' rent paid to someone who isn't the owner;
- photos that don't match reality, and hidden problems (water supply, power cuts, rainy-season road access);
- no track record for landlords or tenants.

The core problem on both sides is **trust**. Cite237 is a trust layer for renting.

## Users
| Role | Needs |
|---|---|
| **House hunter (tenant)** | Browse honest listings free, contact real owners cheaply, avoid scams |
| **Landlord** | List for free, reach serious tenants, avoid unpaid rent |
| **Agent** | List many properties, stand out with a Verified badge, see lead analytics |
| **Verifier** (field staff) | Visit properties, take geotagged photos/video, approve listings |
| **Admin** | Review ID checks, moderate listings, resolve disputes, manage prices |

## How Cite237 earns money (freemium hybrid; see `MONETIZATION.md`)
- **Free:** browsing everything; 2 live listings per landlord or agent.
- **Tenants:** single contact unlocks or a 7/30-day Hunter Pass to see owners' phone and WhatsApp.
- **Landlords and agents:** featured boosts (7/14/30 days); Landlord Plus and Pro Agent subscriptions.
- Low launch prices, shown against a struck-through regular price.
- **Optional later (Phase 7):** protected payment, where the tenant's deposit is held by a licensed aggregator until move-in is confirmed.

## Market constraints
- Mostly Android phones, often low-end; expensive, unstable data; frequent power cuts → mobile-first, light, PWA, offline-friendly.
- Bilingual **French (default) and English**.
- Payments: **MTN Mobile Money and Orange Money**, currency **XAF** (whole numbers only).
- Phone number is the identity (+237 6XX XXX XXX); WhatsApp is the main channel, with SMS as fallback.

## Owner's portfolio context
The same owner also builds *Learn Quick* (an EN/FR tutoring app) and *CleanSphere* (waste management); patterns like the MoMo/Orange Money integration can be shared across them.
