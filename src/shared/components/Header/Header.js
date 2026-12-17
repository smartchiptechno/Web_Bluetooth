import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import './Header.scss';
import { faSignOut } from '@fortawesome/free-solid-svg-icons';
import { ButtonGroup, Dropdown, OverlayTrigger, Tooltip } from 'react-bootstrap';
import brandLogo from '../../../assets/smatrchipLogo.png';
import { useDispatch, useSelector } from 'react-redux';
import { useEffect } from 'react';
import { clearUserInfo } from '../../../modules/authentication/store/userInfoSlice';
import { AppConstants, clearLocalStorage, getItemFromLocalStorage } from '../../utils/localStorage';
import { Link, useNavigate } from 'react-router-dom';
import { useLogoutMutation } from '../../../modules/authentication/store/authenticateEndPoints';
import { disconnectAllBluetoothDevices } from '../../utils/hardwareCleanup';



const Header = () => {
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const [logout] = useLogoutMutation();

    const userInfo = useSelector((state) => state?.userInfoSlice?.userInfo)
    useEffect(() => {
        console.log('userInfo', userInfo)
    }, [userInfo])
    const displayLabel = userInfo?.dairyName || userInfo?.deviceName || (userInfo && Object.keys(userInfo).length === 0 ? "" : "User");

    const handleLogout = async () => {
        try {
            await logout({ refreshToken: getItemFromLocalStorage(AppConstants.refreshToken) }).unwrap();

        } catch (error) {

        }
        clearLocalStorage();
        await disconnectAllBluetoothDevices();
        dispatch(clearUserInfo());
        navigate('/login');
    };



    return (
        <div className="mainHeader text-white">
            <div className="h-100 appNav d-flex justify-content-between w-100">
                <div className="d-flex appbrand align-items-center">
                    <Link to='/'>
                        <img
                            src={brandLogo}
                            height={42}
                            alt="Smartek Logo"
                            style={{ width: "auto", borderRadius: 0 }}
                        />

                    </Link>
                    <p className="brand m-0 px-2">Smartek</p>
                </div>

                <div className="d-flex align-items-center">
                    <Dropdown as={ButtonGroup} className="desktopProfileDropdown">
                        <Dropdown.Toggle split variant="success" id="dropdown-split-basic">

                            {(userInfo?.dairyName || userInfo?.deviceName) && (
                                <span className="profileName px-2 text-capitalize fw-bold">{displayLabel}</span>
                            )}
                            {/* <img className="profileImage" src={
                                'https://www.gravatar.com/avatar/2c7d99fe281ecd3bcd65ab915bac6dd5?s=250"'} /> */}
                        </Dropdown.Toggle>

                        <Dropdown.Menu>
                            <Dropdown.Item onClick={handleLogout}>
                                <FontAwesomeIcon icon={faSignOut} className="me-2" />
                                Logout
                            </Dropdown.Item>
                        </Dropdown.Menu>
                    </Dropdown>
                    <OverlayTrigger
                        placement="left"
                        overlay={
                            <Tooltip id="mobile-logout-tooltip">
                                {displayLabel ? `${displayLabel} (Logout)` : "Logout"}
                            </Tooltip>
                        }
                    >
                        <button
                            type="button"
                            className="mobileLogoutBtn"
                            onClick={handleLogout}
                            aria-label={displayLabel ? `Logout ${displayLabel}` : "Logout"}
                        >
                            <FontAwesomeIcon icon={faSignOut} />
                        </button>
                    </OverlayTrigger>
                </div>
            </div>
        </div>
    );
};

export default Header;
