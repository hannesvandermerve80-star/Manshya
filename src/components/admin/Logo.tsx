import './theme.css'
import logoOnLight from '../manshya/assets/manshya-logo.png'
import logoOnDark from '../manshya/assets/manshya-logo-light.png'

/** Sign-in and full logo for the back office: the teal wordmark on light, the light wordmark on dark. CSS hides the
 * inactive one (display: none), so screen readers announce exactly one. */
export function Logo() {
  return <>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="mb-logo mb-logo--light" src={logoOnLight.src} width={220} height={50} alt="Manshya Bank back office" />
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="mb-logo mb-logo--dark" src={logoOnDark.src} width={220} height={50} alt="Manshya Bank back office" />
  </>
}
