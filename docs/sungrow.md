# Sungrow Integration

ChargeHA reads solar production from iSolarCloud, Sungrow's own cloud service.
You log in with the same account you use in the iSolarCloud app, pick your
plant, and ChargeHA polls it for live readings.

There is no local connection. Everything goes through Sungrow's servers, so the
inverter does not need to be reachable on your network, but an internet outage
at either end stops the readings.

## What it works with

Any Sungrow inverter registered in iSolarCloud on the **Australian** server
(`augateway.isolarcloud.com`). The **Server region** setting lists only
Australia for now; other iSolarCloud regions will be added to it once they have
been tested.

It has been tested on a solar-only plant, with no Sungrow meter and no battery.
On that plant iSolarCloud reports solar production, and nothing for grid, home
consumption or battery.

If your plant has a Sungrow meter or battery, ChargeHA passes those readings
through, but they have not been checked against a real plant. In particular, the
**direction** of grid and battery power is unverified: ChargeHA expects grid
power to be positive when importing and battery power to be positive when
discharging, and iSolarCloud may use the opposite sign. A flipped grid sign
would make ChargeHA treat import as export and charge from the grid.

Before relying on it, compare the ChargeHA dashboard with the iSolarCloud app
while the house is importing, and while the battery is charging. If either
direction is reversed, or the numbers look wrong, please open an issue and use
Gross Solar (below) in the meantime.

## Charging without a meter

Without a meter, ChargeHA cannot see grid export, so the default **Excess
Solar** reference never sees spare solar and never starts charging.

Set it up this way instead, in **Settings → Solar Tracking**:

1. Set **Reference** to **Gross Solar**. ChargeHA then charges from total panel
   output, whatever the house is using.
2. Set **Solar margin** to roughly what your house uses during the day, for
   example `0.5` kW. The margin is subtracted from panel output before charging,
   so it stands in for the home consumption ChargeHA can't measure.

A larger margin imports less from the grid on a busy day. A smaller one starts
charging earlier.

## Setup

1. In the setup wizard, choose **Sungrow (Cloud / iSolarCloud)** as your energy
   source.
2. Leave **Server region** on Australia, then enter the email address and
   password for your iSolarCloud account — the same credentials as the
   iSolarCloud app.
3. Click **Load Plants**. ChargeHA logs in and lists every plant on the account.
4. Click **Use** next to your plant.
5. Click **Test Connection**. It confirms the login works and that the plant's
   details can be read.

If you change the email, password or plant after testing, test again before
continuing. Next saves only the values that were tested.

The password is stored in the database, and encrypted at rest only if
`ENCRYPTION_KEY` is set. You can change the account, password or plant later
from the plugin's settings panel.

## Polling

Readings refresh every **60 seconds**. iSolarCloud itself only updates a plant
about every 5 minutes, so ChargeHA reacts to a passing cloud later than a local
integration would. Charging still tracks solar, on a slower cadence.

## Logins

ChargeHA logs in once and reuses the session. When iSolarCloud expires it,
ChargeHA logs in again and retries the reading once.

iSolarCloud locks an account after a few wrong passwords. If it rejects the
password, ChargeHA stops logging in altogether rather than spending another
attempt on every poll, and reports the energy source as failed. If you changed
your password in the iSolarCloud app, update it in the plugin's settings panel;
ChargeHA logs in again as soon as you save.

Other failures, such as iSolarCloud being unreachable, are retried on the next
poll as usual.
